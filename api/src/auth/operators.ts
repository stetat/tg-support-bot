/**
 * Who counts as an operator.
 *
 * OPERATOR_IDS stays the access decision, as decided in #3; the Operator table
 * is the directory that gives Chat.operatorId a real foreign key and a name to
 * show. The allowlist is read when a token is minted, not on every request, so
 * this module has exactly one caller per direction.
 */

import { prisma } from '../db.js';

export function allowlist(): bigint[] {
  return (process.env.OPERATOR_IDS ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      try {
        return BigInt(part);
      } catch {
        return null;
      }
    })
    .filter((id): id is bigint => id !== null);
}

export function isAllowed(telegramId: bigint): boolean {
  return allowlist().includes(telegramId);
}

export type OperatorRecord = { id: number; telegramId: bigint; name: string };

export type LookupResult =
  | { ok: true; operator: OperatorRecord }
  | { ok: false; status: 403; reason: string };

/**
 * Resolves an allowlisted Telegram id to its row, creating it when the seed has
 * not run for a freshly added operator. Without the upsert, adding an id to
 * OPERATOR_IDS would need a manual seed before that person could log in.
 */
export async function lookupOperator(
  telegramId: bigint,
  displayName?: string | null,
): Promise<LookupResult> {
  if (!isAllowed(telegramId)) {
    return { ok: false, status: 403, reason: 'This Telegram id is not on the operator allowlist' };
  }

  const name = displayName?.trim() || `Operator ${telegramId}`;
  const operator = await prisma.operator.upsert({
    where: { telegramId },
    update: {},
    create: { telegramId, name },
  });

  return {
    ok: true,
    operator: { id: operator.id, telegramId: operator.telegramId, name: operator.name },
  };
}
