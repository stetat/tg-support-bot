import { Router } from 'express';
import { z } from 'zod';

import { prisma } from '../db.js';
import { requireInternalKey } from '../middleware/internal-key.js';
import { validateBody } from '../middleware/validate.js';
import { emitChatNew, emitChatUpdated, emitMessageNew } from '../realtime.js';
import { chatDto, chatListItemDto, messageDto } from '../serializers.js';

const userMessageSchema = z.object({
  telegramUserId: z.union([z.string(), z.number()]).transform((value) => BigInt(value)),
  telegramChatId: z.union([z.string(), z.number()]).transform((value) => BigInt(value)),
  text: z.string().trim().min(1).max(4096),
  username: z.string().max(64).optional(),
  firstName: z.string().max(128).optional(),
});

export const webhookRouter = Router();

webhookRouter.post(
  '/user-message',
  requireInternalKey,
  validateBody(userMessageSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.output<typeof userMessageSchema>;

      // One live conversation per user. A closed chat is history, so the next
      // message opens a fresh one.
      const existing = await prisma.chat.findFirst({
        where: { telegramUserId: body.telegramUserId, status: { not: 'CLOSED' } },
        orderBy: { createdAt: 'desc' },
      });

      const chat =
        existing ??
        (await prisma.chat.create({
          data: {
            telegramUserId: body.telegramUserId,
            telegramChatId: body.telegramChatId,
            username: body.username,
            firstName: body.firstName,
          },
        }));

      const message = await prisma.message.create({
        data: { chatId: chat.id, senderType: 'USER', text: body.text },
      });

      // Touch the chat so the operator list can sort by real activity, and
      // refresh the profile fields — people rename themselves in Telegram.
      const touched = await prisma.chat.update({
        where: { id: chat.id },
        data: {
          updatedAt: new Date(),
          username: body.username ?? chat.username,
          firstName: body.firstName ?? chat.firstName,
        },
        include: { operator: true },
      });

      const created = existing === null;
      const dto = messageDto(message);

      // A new chat arrives as one item ready for the list; an existing one only
      // moved, so the list already has it and needs the updated header.
      if (created) {
        emitChatNew(chatListItemDto({ ...touched, messages: [message] }));
      } else {
        emitChatUpdated(chatDto(touched));
      }
      emitMessageNew(chat.id, dto);

      res.status(201).json({
        chat: chatDto(touched),
        message: dto,
        chatCreated: created,
      });
    } catch (error) {
      next(error);
    }
  },
);
