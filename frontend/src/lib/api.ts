/**
 * API client.
 *
 * Talks to a relative /api path that the Vite dev server proxies to the api
 * container. The mini app runs on the operator's phone, so an absolute
 * localhost URL would point at the phone; same-origin also means one tunnel
 * covers both the app and the API.
 */

import type { Chat, ChatWithMessages, Filter, Message, Operator, Session } from '../types';

const BASE = '/api';

/** The shape every failing route returns, established in #3. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, 'network_error', 'Cannot reach the server');
  }

  if (!response.ok) {
    let code = `http_${response.status}`;
    let message = 'Request failed';
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      // A proxy or a crash can answer with something that is not our envelope.
    }
    throw new ApiError(response.status, code, message);
  }

  return (await response.json()) as T;
}

export function validateInitData(initData: string): Promise<Session & { expiresIn: number }> {
  return request('/auth/validate', {
    method: 'POST',
    body: JSON.stringify({ initData }),
  });
}

export function devLogin(telegramId: string): Promise<Session & { expiresIn: number }> {
  return request('/auth/dev', {
    method: 'POST',
    body: JSON.stringify({ telegramId }),
  });
}

/**
 * Open and Closed are status filters; Mine is the work this operator currently
 * holds, which is operatorId plus IN_PROGRESS — without the status a closed
 * chat would show up under both Mine and Closed.
 */
export function listChats(
  filter: Filter,
  session: Session,
  page: { limit: number; offset: number },
): Promise<{ chats: Chat[]; hasMore: boolean }> {
  const params = new URLSearchParams();
  params.set('limit', String(page.limit));
  params.set('offset', String(page.offset));
  if (filter === 'open') {
    params.set('status', 'OPEN');
  } else if (filter === 'closed') {
    params.set('status', 'CLOSED');
  } else {
    params.set('status', 'IN_PROGRESS');
    params.set('operatorId', String(session.operator.id));
  }

  return request(`/chats?${params.toString()}`, {}, session.token);
}

export function getChat(id: number, session: Session): Promise<{ chat: ChatWithMessages }> {
  return request(`/chats/${id}`, {}, session.token);
}

/** Answers as soon as the message is stored. How Telegram took it arrives
 *  separately, as a message:delivery event. */
export function sendMessage(
  id: number,
  text: string,
  session: Session,
): Promise<{ message: Message }> {
  return request(
    `/chats/${id}/messages`,
    { method: 'POST', body: JSON.stringify({ text }) },
    session.token,
  );
}

/**
 * claim/release/close answer with the chat WITHOUT its messages, unlike
 * getChat. Callers must merge the header and keep the history they already
 * hold — assigning the response wholesale blanks the conversation.
 */
export type ChatAction = 'claim' | 'release' | 'close';

export function actOnChat(
  id: number,
  action: ChatAction,
  session: Session,
): Promise<{ chat: Chat }> {
  return request(`/chats/${id}/${action}`, { method: 'POST' }, session.token);
}

export function listOperators(session: Session): Promise<{ operators: Operator[] }> {
  return request('/operators', {}, session.token);
}

/** Hands the chat to someone else. The chat stays IN_PROGRESS; only the
 *  holder changes. */
export function transferChat(
  id: number,
  operatorId: number,
  session: Session,
): Promise<{ chat: Chat }> {
  return request(
    `/chats/${id}/transfer`,
    { method: 'POST', body: JSON.stringify({ operatorId }) },
    session.token,
  );
}
