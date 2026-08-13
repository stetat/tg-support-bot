/**
 * Outbound delivery to Telegram.
 *
 * The API owns the bot token: the bot only ever calls us, there is no channel
 * back. Every failure here is reported, never thrown — the operator's message
 * is already in the database by the time we get called, and losing the request
 * over a Telegram hiccup would be worse than a chat the user has to be told
 * about out of band.
 */

import { emitMessageDelivery } from './realtime.js';

const TIMEOUT_MS = 10_000;

export type DeliveryResult = { delivered: true } | { delivered: false; reason: string };

type TelegramResponse = { ok?: boolean; description?: string };

export async function sendMessage(chatId: bigint, text: string): Promise<DeliveryResult> {
  const token = (process.env.BOT_TOKEN ?? '').trim();
  if (!token) {
    // A fresh clone has no token yet. Serving the API is still useful, so this
    // is a warning rather than a failed request.
    console.warn('telegram: BOT_TOKEN is empty — skipping delivery');
    return { delivered: false, reason: 'no_token' };
  }

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId.toString(), text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const payload = (await response.json()) as TelegramResponse;

    if (!payload.ok) {
      // 403 lands here when the user blocked the bot — routine, not a bug, and
      // nothing a retry would fix.
      const reason = payload.description ?? `http_${response.status}`;
      console.warn(`telegram: chat ${chatId} rejected delivery: ${reason}`);
      return { delivered: false, reason };
    }

    return { delivered: true };
  } catch (error) {
    // Timeout, DNS, connection reset, or a non-JSON body from a proxy.
    const reason = error instanceof Error ? error.message : 'request failed';
    console.warn(`telegram: chat ${chatId} delivery failed: ${reason}`);
    return { delivered: false, reason: 'request_failed' };
  }
}

/**
 * Delivers after the route has already answered, then reports the outcome over
 * the socket.
 *
 * The operator waits for confirmation that we accepted their message, which the
 * database write already guarantees — not for Telegram to digest it. Awaiting
 * delivery inside the request made every reply cost the full timeout whenever
 * Telegram was slow.
 *
 * Nothing here may reject: an unhandled rejection in a floating promise takes
 * the whole process down, so the catch is a safety net rather than a formality.
 */
export function deliverInBackground(
  chatId: number,
  telegramChatId: bigint,
  messageId: number,
  text: string,
): void {
  void sendMessage(telegramChatId, text)
    .then((result) => {
      emitMessageDelivery(
        chatId,
        messageId,
        result.delivered,
        result.delivered ? undefined : result.reason,
      );
    })
    .catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : 'delivery crashed';
      console.error(`telegram: background delivery for message ${messageId} threw: ${reason}`);
      emitMessageDelivery(chatId, messageId, false, 'delivery_failed');
    });
}
