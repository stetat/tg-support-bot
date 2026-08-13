export type ChatStatus = 'OPEN' | 'IN_PROGRESS' | 'CLOSED';

export type Operator = {
  id: number;
  telegramId: string;
  name: string;
};

export type Message = {
  id: number;
  chatId: number;
  senderType: 'USER' | 'OPERATOR';
  text: string;
  createdAt: string;
};

export type Chat = {
  id: number;
  telegramUserId: string;
  telegramChatId: string;
  username: string | null;
  firstName: string | null;
  status: ChatStatus;
  operator: Operator | null;
  createdAt: string;
  updatedAt: string;
  lastMessage: Message | null;
};

/**
 * What GET /chats/:id returns. Deliberately a separate type from Chat: the
 * claim/release/close routes answer with a Chat and no messages at all.
 */
export type ChatWithMessages = Omit<Chat, 'lastMessage'> & {
  messages: Message[];
};

export type Session = {
  token: string;
  operator: Operator;
};

/** The three tabs, and what each one asks the API for. */
export type Filter = 'open' | 'mine' | 'closed';
