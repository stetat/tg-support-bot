/**
 * Push channel to the operator mini app.
 *
 * Routes emit from here rather than the database layer: they are the ones
 * changing state, and they already know which of the three things happened.
 * Payloads reuse the REST serializers so a pushed chat and a fetched chat are
 * the same shape.
 */

import type { Server as HttpServer } from 'node:http';

import { Server, type Socket } from 'socket.io';

import { verifyOperatorToken } from './auth/token.js';
import type { chatDto, chatListItemDto, messageDto } from './serializers.js';

export type ChatPayload = ReturnType<typeof chatDto>;
export type ChatListPayload = ReturnType<typeof chatListItemDto>;
export type MessagePayload = ReturnType<typeof messageDto>;

let io: Server | null = null;

/**
 * Reads the token the client puts in the handshake.
 *
 * The same JWT as the routes, verified by the same function: a second way to
 * prove you are an operator would be a second place to get it wrong.
 */
function authenticate(socket: Socket, next: (error?: Error) => void): void {
  const raw = socket.handshake.auth?.token;
  const token = typeof raw === 'string' ? raw.trim() : '';

  if (!token) {
    next(new Error('Session token is missing'));
    return;
  }

  const verified = verifyOperatorToken(token);
  if (!verified.ok) {
    next(new Error(verified.reason));
    return;
  }

  socket.data.operatorId = verified.claims.operatorId;
  next();
}

export function initRealtime(server: HttpServer): Server {
  io = new Server(server, {
    // socket.io has its own CORS policy, separate from the cors() middleware
    // on the Express app. Through the Vite proxy everything is same-origin and
    // this never comes up, but a direct connection to :3000 is silently
    // refused without it.
    cors: { origin: true },
  });

  io.use(authenticate);

  io.on('connection', (socket) => {
    console.log(`realtime: operator ${socket.data.operatorId} connected`);
    socket.on('disconnect', () => {
      console.log(`realtime: operator ${socket.data.operatorId} disconnected`);
    });
  });

  return io;
}

export async function closeRealtime(): Promise<void> {
  if (io) {
    await io.close();
    io = null;
  }
}

/** Every operator sees every chat, so there is nothing to scope these to. */
export function emitChatNew(chat: ChatListPayload): void {
  io?.emit('chat:new', { chat });
}

export function emitChatUpdated(chat: ChatPayload): void {
  io?.emit('chat:updated', { chat });
}

export function emitMessageNew(chatId: number, message: MessagePayload): void {
  io?.emit('message:new', { chatId, message });
}

/**
 * How one delivery attempt ended, sent after the route has already answered.
 * This is the only way to report something that happens after the response.
 */
export function emitMessageDelivery(
  chatId: number,
  messageId: number,
  delivered: boolean,
  reason?: string,
): void {
  io?.emit('message:delivery', { chatId, messageId, delivered, reason });
}
