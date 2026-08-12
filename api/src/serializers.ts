import type { Chat, Message, Operator } from '@prisma/client';

/**
 * Telegram ids are BigInt in the database and JSON.stringify refuses those,
 * so every id crosses the wire as a string.
 */
export function messageDto(message: Message) {
  return {
    id: message.id,
    chatId: message.chatId,
    senderType: message.senderType,
    text: message.text,
    createdAt: message.createdAt.toISOString(),
  };
}

type ChatWithRelations = Chat & {
  operator?: Operator | null;
  messages?: Message[];
};

export function chatDto(chat: ChatWithRelations) {
  return {
    id: chat.id,
    telegramUserId: chat.telegramUserId.toString(),
    telegramChatId: chat.telegramChatId.toString(),
    username: chat.username,
    firstName: chat.firstName,
    status: chat.status,
    operator: chat.operator
      ? {
          id: chat.operator.id,
          telegramId: chat.operator.telegramId.toString(),
          name: chat.operator.name,
        }
      : null,
    createdAt: chat.createdAt.toISOString(),
    updatedAt: chat.updatedAt.toISOString(),
  };
}

/** List item: the chat plus the preview the operator list needs. */
export function chatListItemDto(chat: ChatWithRelations) {
  const last = chat.messages?.[0];
  return {
    ...chatDto(chat),
    lastMessage: last ? messageDto(last) : null,
  };
}

export function chatWithMessagesDto(chat: ChatWithRelations) {
  return {
    ...chatDto(chat),
    messages: (chat.messages ?? []).map(messageDto),
  };
}
