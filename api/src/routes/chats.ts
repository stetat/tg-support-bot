import { type ChatStatus, Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';

import { prisma } from '../db.js';
import { badRequest, conflict, forbidden, notFound } from '../errors.js';
import { resolveOperator } from '../middleware/operator.js';
import { parseId, validateBody } from '../middleware/validate.js';
import { chatDto, chatListItemDto, chatWithMessagesDto, messageDto } from '../serializers.js';
import { emitChatUpdated, emitMessageNew } from '../realtime.js';
import { deliverInBackground } from '../telegram.js';

const STATUSES = ['OPEN', 'IN_PROGRESS', 'CLOSED'] as const;

const listQuerySchema = z.object({
  status: z.enum(STATUSES).optional(),
  operatorId: z.coerce.number().int().positive().optional(),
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

    const chats = await prisma.chat.findMany({
      where: {
        status: query.data.status as ChatStatus | undefined,
        operatorId: query.data.operatorId,
      },
      orderBy: { updatedAt: 'desc' },
      include: {
        operator: true,
        messages: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });

    res.json({ chats: chats.map(chatListItemDto) });
  } catch (error) {
    next(error);
  }
});

chatsRouter.get('/:id', resolveOperator, async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'chat');
    const chat = await prisma.chat.findUnique({
      where: { id },
      include: { operator: true, messages: { orderBy: { createdAt: 'asc' } } },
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
      const current = await prisma.chat.findUnique({
        where: { id },
        include: { operator: true },
      });

      if (!current) {
        throw notFound(`Chat ${id} does not exist`);
      }

      throw conflict('chat_already_taken', 'This chat is no longer open', {
        status: current.status,
        operator: current.operator ? current.operator.name : null,
      });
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

/** Shared guard: the chat must exist, be in progress, and be ours. */
async function requireOwnedChat(id: number, operatorId: number) {
  const chat = await prisma.chat.findUnique({ where: { id }, include: { operator: true } });

  if (!chat) {
    throw notFound(`Chat ${id} does not exist`);
  }
  if (chat.status === 'CLOSED') {
    throw conflict('chat_closed', 'Closed chats are read-only');
  }
  if (chat.status !== 'IN_PROGRESS' || chat.operatorId === null) {
    throw conflict('chat_not_claimed', 'Claim this chat first');
  }
  if (chat.operatorId !== operatorId) {
    throw forbidden(`Chat is handled by ${chat.operator?.name ?? 'another operator'}`);
  }

  return chat;
}

chatsRouter.post('/:id/release', resolveOperator, async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'chat');
    const operator = req.operator!;
    await requireOwnedChat(id, operator.id);

    const chat = await prisma.chat.update({
      where: { id },
      data: { status: 'OPEN', operatorId: null },
      include: { operator: true },
    });

    const dto = chatDto(chat);
    emitChatUpdated(dto);

    res.json({ chat: dto });
  } catch (error) {
    next(error);
  }
});

chatsRouter.post('/:id/close', resolveOperator, async (req, res, next) => {
  try {
    const id = parseId(req.params.id, 'chat');
    const operator = req.operator!;
    await requireOwnedChat(id, operator.id);

    // operatorId stays, so a closed chat still shows who handled it.
    const chat = await prisma.chat.update({
      where: { id },
      data: { status: 'CLOSED' },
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
      const chat = await requireOwnedChat(id, operator.id);

      const body = req.body as z.output<typeof operatorMessageSchema>;

      const [message] = await prisma.$transaction([
        prisma.message.create({
          data: { chatId: id, senderType: 'OPERATOR', text: body.text },
        }),
        prisma.chat.update({ where: { id }, data: { updatedAt: new Date() } }),
      ]);

      const dto = messageDto(message);

      // Broadcast before delivery, not after: other operators have nothing to
      // do with Telegram, and until #8 this emit sat behind the await — so a
      // slow Telegram froze the conversation for everyone, not just the sender.
      emitMessageNew(id, dto);

      // Fire and forget. The write above is the confirmation the operator is
      // waiting for; how Telegram took it arrives later as message:delivery.
      deliverInBackground(id, chat.telegramChatId, message.id, message.text);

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
