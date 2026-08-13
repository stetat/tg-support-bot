import { type ChatStatus, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';

import { prisma } from '../db.js';
import { type AppError, badRequest, conflict, forbidden, notFound } from '../errors.js';
import { isAllowed } from '../auth/operators.js';
import { resolveOperator } from '../middleware/operator.js';
import { parseId, validateBody } from '../middleware/validate.js';
import { chatDto, chatListItemDto, chatWithMessagesDto, messageDto } from '../serializers.js';
import { emitChatUpdated, emitMessageNew } from '../realtime.js';
import { deliverInBackground } from '../delivery.js';

const STATUSES = ['OPEN', 'IN_PROGRESS', 'CLOSED'] as const;

/** Anything above this in one response is a page nobody reads and a payload
 *  the mini app has to parse on a phone. */
const MAX_PAGE = 50;
const DEFAULT_PAGE = 20;

const listQuerySchema = z.object({
  status: z.enum(STATUSES).optional(),
  operatorId: z.coerce.number().int().positive().optional(),
  // Clamped rather than rejected: a caller asking for too much gets the most
  // we are willing to send, not an error it has to handle. Nonsense falls back
  // to the default instead — asking for "abc" should not earn a bigger page
  // than asking for nothing.
  limit: z.coerce
    .number()
    .int()
    .positive()
    .catch(DEFAULT_PAGE)
    .transform((n) => Math.min(n, MAX_PAGE))
    .optional(),
  offset: z.coerce.number().int().min(0).catch(0).optional(),
});

const transferSchema = z.object({
  operatorId: z.coerce.number().int().positive(),
});

const operatorMessageSchema = z.object({
  text: z.string().trim().min(1).max(4096),
});

export const chatsRouter = Router();

// Reading is operator-only too: these payloads are other people's support
// conversations, and until #5 there was no way to require a session for them.
chatsRouter.get('/', resolveOperator, async (req, res, next) => {
  try {
    const query = listQuerySchema.safeParse(req.query);
    if (!query.success) {
      throw badRequest('invalid_query', 'Query is invalid', query.error.flatten());
    }

    const limit = query.data.limit ?? DEFAULT_PAGE;
    const offset = query.data.offset ?? 0;

    // One more than asked for: if it comes back, there is another page. Cheaper
    // than a second count() over the same filter for a number nobody displays.
    const rows = await prisma.chat.findMany({
      where: {
        status: query.data.status as ChatStatus | undefined,
        operatorId: query.data.operatorId,
      },
      orderBy: { updatedAt: 'desc' },
      skip: offset,
      take: limit + 1,
      include: {
        operator: true,
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          // The card decides "You:" from the author, not the chat holder.
          include: { operator: true },
        },
      },
    });

    const hasMore = rows.length > limit;

    res.json({ chats: rows.slice(0, limit).map(chatListItemDto), hasMore });
  } catch (error) {
    next(error);
  }
});

chatsRouter.get('/:id', resolveOperator, async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'chat');
    const chat = await prisma.chat.findUnique({
      where: { id },
      include: {
        operator: true,
        messages: { orderBy: { createdAt: 'asc' }, include: { operator: true } },
      },
    });

    if (!chat) {
      throw notFound(`Chat ${id} does not exist`);
    }

    res.json({ chat: chatWithMessagesDto(chat) });
  } catch (error) {
    next(error);
  }
});

chatsRouter.post('/:id/claim', resolveOperator, async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'chat');
    const operator = req.operator!;

    // Conditional update: the database decides the race, and the loser gets
    // zero rows back rather than an overwritten claim.
    const claimed = await prisma.chat.updateMany({
      where: { id, status: 'OPEN', operatorId: null },
      data: { status: 'IN_PROGRESS', operatorId: operator.id },
    });

    if (claimed.count === 0) {
      throw await explainLostRace(id, operator.id, 'claim');
    }

    const chat = await prisma.chat.findUniqueOrThrow({
      where: { id },
      include: { operator: true },
    });

    const dto = chatDto(chat);
    emitChatUpdated(dto);

    res.json({ chat: dto });
  } catch (error) {
    next(error);
  }
});

/**
 * Explains a conditional update that matched no rows.
 *
 * Every transition guards itself with `where` and then lands here when the
 * database says the chat was not in the state the caller required. Keeping the
 * state-to-error mapping in one place is the point: four copies of "re-read and
 * work out why" drift apart the first time the statuses change.
 *
 * Which error is right depends on what the caller wanted, hence `intent`.
 * Returns the error for the caller to throw — throwing from in here would not
 * narrow the caller's types, and `if (!x) throw await explain(...)` reads
 * straighter than trusting a helper never to come back.
 */
async function explainLostRace(
  id: number,
  operatorId: number,
  intent: 'claim' | 'own',
): Promise<AppError> {
  const current = await prisma.chat.findUnique({
    where: { id },
    include: { operator: true },
  });

  if (!current) {
    return notFound(`Chat ${id} does not exist`);
  }

  const taken = () =>
    conflict('chat_already_taken', 'This chat is no longer open', {
      status: current.status,
      operator: current.operator ? current.operator.name : null,
    });

  // Wanted an unclaimed chat: anything else means somebody got there first.
  if (intent === 'claim') {
    return taken();
  }

  // Wanted a chat we already hold.
  if (current.status === 'CLOSED') {
    return conflict('chat_closed', 'Closed chats are read-only');
  }
  if (current.status !== 'IN_PROGRESS' || current.operatorId === null) {
    return conflict('chat_not_claimed', 'Claim this chat first');
  }
  if (current.operatorId !== operatorId) {
    return forbidden(`Chat is handled by ${current.operator?.name ?? 'another operator'}`);
  }

  // Ownership reads correct now, so the chat moved and moved back between the
  // update and this read. Rare, but a lie would be worse than a stale answer.
  return taken();
}

/** The precondition every owner-only transition writes under. */
const ownedBy = (id: number, operatorId: number) => ({
  id,
  status: 'IN_PROGRESS' as const,
  operatorId,
});

chatsRouter.post('/:id/release', resolveOperator, async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'chat');
    const operator = req.operator!;

    // Conditional, like claim: checking first and writing second leaves a gap
    // in which the chat can move on, and the write would land anyway.
    const released = await prisma.chat.updateMany({
      where: ownedBy(id, operator.id),
      data: { status: 'OPEN', operatorId: null },
    });

    if (released.count === 0) {
      throw await explainLostRace(id, operator.id, 'own');
    }

    const chat = await prisma.chat.findUniqueOrThrow({
      where: { id },
      include: { operator: true },
    });

    const dto = chatDto(chat);
    emitChatUpdated(dto);

    res.json({ chat: dto });
  } catch (error) {
    next(error);
  }
});

/**
 * Hand a chat to a named colleague.
 *
 * An assignment, not an offer: accepting and declining would need a pending
 * state, a timeout for a recipient who never answers, and a rule for where the
 * chat lands then. The status stays IN_PROGRESS on purpose — passing through
 * the open queue is what release already does.
 */
chatsRouter.post(
  '/:id/transfer',
  resolveOperator,
  validateBody(transferSchema),
  async (req, res, next) => {
    try {
      const id = parseId(req.params.id, 'chat');
      const operator = req.operator!;
      const { operatorId: targetId } = req.body as z.output<typeof transferSchema>;

      if (targetId === operator.id) {
        throw badRequest('transfer_to_self', 'Pick a different operator');
      }

      const target = await prisma.operator.findUnique({ where: { id: targetId } });
      if (!target || !isAllowed(target.telegramId)) {
        // Allowlisted is the access question, and auth/operators.ts answers it
        // for every route. A second rule here would be a second thing to keep
        // in step.
        throw forbidden('That operator cannot take chats');
      }

      const moved = await prisma.chat.updateMany({
        where: ownedBy(id, operator.id),
        data: { operatorId: target.id },
      });

      if (moved.count === 0) {
        throw await explainLostRace(id, operator.id, 'own');
      }

      const chat = await prisma.chat.findUniqueOrThrow({
        where: { id },
        include: { operator: true },
      });

      const dto = chatDto(chat);
      emitChatUpdated(dto);

      res.json({ chat: dto });
    } catch (error) {
      next(error);
    }
  },
);

chatsRouter.post('/:id/close', resolveOperator, async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'chat');
    const operator = req.operator!;

    // operatorId stays, so a closed chat still shows who handled it — which is
    // exactly why this must be conditional. Unguarded, a close racing a release
    // would stamp our id onto a chat somebody else had already taken.
    const closed = await prisma.chat.updateMany({
      where: ownedBy(id, operator.id),
      data: { status: 'CLOSED' },
    });

    if (closed.count === 0) {
      throw await explainLostRace(id, operator.id, 'own');
    }

    const chat = await prisma.chat.findUniqueOrThrow({
      where: { id },
      include: { operator: true },
    });

    const dto = chatDto(chat);
    emitChatUpdated(dto);

    res.json({ chat: dto });
  } catch (error) {
    next(error);
  }
});

chatsRouter.post(
  '/:id/messages',
  resolveOperator,
  validateBody(operatorMessageSchema),
  async (req, res, next) => {
    try {
      const id = parseId(req.params.id, 'chat');
      const operator = req.operator!;
      const body = req.body as z.output<typeof operatorMessageSchema>;

      // Interactive, not the array form: this has to branch on how many rows
      // the guard matched, and the array form cannot. The conditional update
      // goes first and acts as the lock — zero rows rolls the whole thing back,
      // so a reply can never land in a chat we no longer hold.
      const written = await prisma.$transaction(async (tx) => {
        const held = await tx.chat.updateMany({
          where: ownedBy(id, operator.id),
          data: { updatedAt: new Date() },
        });

        if (held.count === 0) {
          return null;
        }

        const message = await tx.message.create({
          // PENDING from the start: delivery runs after this transaction, and a
          // row that never says so would be indistinguishable from a user
          // message on reload.
          data: {
            chatId: id,
            senderType: 'OPERATOR',
            text: body.text,
            operatorId: operator.id,
            deliveryStatus: 'PENDING',
          },
          include: { operator: true },
        });

        // Read inside the transaction: it used to come from the ownership check
        // that no longer happens out here, and delivery needs it.
        const chat = await tx.chat.findUniqueOrThrow({
          where: { id },
          select: { telegramChatId: true },
        });

        return { message, telegramChatId: chat.telegramChatId };
      });

      if (!written) {
        throw await explainLostRace(id, operator.id, 'own');
      }

      const { message, telegramChatId } = written;
      const dto = messageDto(message);

      // Broadcast before delivery, not after: other operators have nothing to
      // do with Telegram, and until #8 this emit sat behind the await — so a
      // slow Telegram froze the conversation for everyone, not just the sender.
      emitMessageNew(id, dto);

      // Fire and forget. The write above is the confirmation the operator is
      // waiting for; how Telegram took it arrives later as message:delivery.
      deliverInBackground(id, telegramChatId, message.id, message.text);

      res.status(201).json({ message: dto });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        next(notFound(`Chat ${req.params.id} does not exist`));
        return;
      }
      next(error);
    }
  },
);
