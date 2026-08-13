/**
 * Delivering an operator's reply and recording how it went.
 *
 * Split from telegram.ts on purpose: that module wraps one Telegram call and
 * should stay about Telegram. This one owns the sequence — send, write the
 * outcome down, tell the operators — and is the only place that knows a reply
 * has a delivery history at all.
 */

import { prisma } from './db.js';
import { emitMessageDelivery } from './realtime.js';
import { sendMessage } from './telegram.js';

/**
 * Runs after the route has already answered.
 *
 * The operator waits for confirmation that we accepted their message, which the
 * database write guarantees — not for Telegram to digest it. Nothing here may
 * reject: an unhandled rejection in a floating promise takes the process down.
 */
export function deliverInBackground(
  chatId: number,
  telegramChatId: bigint,
  messageId: number,
  text: string,
): void {
  void sendMessage(telegramChatId, text)
    .then(async (result) => {
      const reason = result.delivered ? null : result.reason;

      await prisma.message.update({
        where: { id: messageId },
        data: {
          deliveryStatus: result.delivered ? 'DELIVERED' : 'FAILED',
          deliveryError: reason,
        },
      });

      // Emitted after the write, so a client that refetches on the back of this
      // event cannot read a row that still says PENDING.
      emitMessageDelivery(chatId, messageId, result.delivered, reason ?? undefined);
    })
    .catch(async (error: unknown) => {
      const reason = error instanceof Error ? error.message : 'delivery crashed';
      console.error(`delivery: message ${messageId} threw: ${reason}`);

      await prisma.message
        .update({
          where: { id: messageId },
          data: { deliveryStatus: 'FAILED', deliveryError: 'delivery_failed' },
        })
        .catch(() => {
          // The database is the thing that just failed us, most likely. There
          // is nowhere left to record this, so the log above is the record.
        });

      emitMessageDelivery(chatId, messageId, false, 'delivery_failed');
    });
}
