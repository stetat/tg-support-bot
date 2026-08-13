/**
 * Live updates from the API.
 *
 * Connects to the mini app's own origin on /api/socket.io: the Vite proxy
 * strips /api, so the server sees its default path and one tunnel still covers
 * the app, the API and this socket.
 *
 * One connection per session, fanned out to subscribers. Letting each screen
 * open its own socket would multiply connections per operator and, worse, make
 * "who is listening" depend on which screen happens to be mounted.
 */

import { io, type Socket } from 'socket.io-client';

import type { Chat, Message, Session } from '../types';

export type Listener = {
  onChatNew?: (chat: Chat) => void;
  onChatUpdated?: (chat: Chat) => void;
  onMessageNew?: (chatId: number, message: Message) => void;
  /** How one delivery attempt ended, well after the reply was accepted. */
  onMessageDelivery?: (messageId: number, delivered: boolean, reason?: string) => void;
  /** Fired after a drop and recovery. Events missed meanwhile are gone — there
   *  is no replay buffer — so subscribers must refetch what they show. */
  onReconnect?: () => void;
};

const listeners = new Set<Listener>();

export function subscribe(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function fanOut(apply: (listener: Listener) => void): void {
  for (const listener of listeners) {
    apply(listener);
  }
}

export function connectRealtime(session: Session): () => void {
  const socket: Socket = io({
    path: '/api/socket.io',
    auth: { token: session.token },
  });

  socket.on('chat:new', (payload: { chat: Chat }) =>
    fanOut((l) => l.onChatNew?.(payload.chat)),
  );
  socket.on('chat:updated', (payload: { chat: Chat }) =>
    fanOut((l) => l.onChatUpdated?.(payload.chat)),
  );
  socket.on('message:new', (payload: { chatId: number; message: Message }) =>
    fanOut((l) => l.onMessageNew?.(payload.chatId, payload.message)),
  );

  socket.on(
    'message:delivery',
    (payload: { messageId: number; delivered: boolean; reason?: string }) =>
      fanOut((l) => l.onMessageDelivery?.(payload.messageId, payload.delivered, payload.reason)),
  );

  socket.io.on('reconnect', () => fanOut((l) => l.onReconnect?.()));

  return () => {
    socket.close();
  };
}
