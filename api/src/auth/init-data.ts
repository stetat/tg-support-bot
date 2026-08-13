/**
 * Telegram Mini App initData verification.
 *
 * Hand-rolled on node:crypto: the algorithm is a dozen lines and this is the
 * one place where an opaque dependency would be hardest to audit. JWT handling
 * is the opposite trade and lives in ./token.ts on a library.
 *
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */

import crypto from 'node:crypto';

/** How long a signed initData payload stays usable. */
export const MAX_AUTH_AGE_SECONDS = 24 * 60 * 60;

export type InitDataUser = {
  id: bigint;
  firstName: string | null;
  username: string | null;
};

export type InitDataResult =
  | { ok: true; user: InitDataUser }
  | { ok: false; reason: string };

/**
 * The check string is every field except `hash`, sorted by key, joined with
 * newlines.
 *
 * `hash` is the only exclusion. `signature` belongs to Telegram's separate
 * Ed25519 scheme, but it is still a field of initData and still counts towards
 * the HMAC — dropping it produced a shorter string and a hash that never
 * matched anything real.
 */
function dataCheckString(params: URLSearchParams): string {
  const pairs: string[] = [];
  for (const [key, value] of params) {
    if (key === 'hash') {
      continue;
    }
    pairs.push(`${key}=${value}`);
  }
  return pairs.sort().join('\n');
}

function equalHex(a: string, b: string): boolean {
  // timingSafeEqual throws on length mismatch, so guard before comparing and
  // never short-circuit on content.
  if (a.length !== b.length) {
    return false;
  }
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export function verifyInitData(
  initData: string,
  botToken: string,
  now: Date = new Date(),
): InitDataResult {
  if (!botToken) {
    return { ok: false, reason: 'BOT_TOKEN is not configured on the server' };
  }

  const params = new URLSearchParams(initData);

  const hash = params.get('hash');
  if (!hash) {
    return { ok: false, reason: 'initData has no hash' };
  }

  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = crypto
    .createHmac('sha256', secret)
    .update(dataCheckString(params))
    .digest('hex');

  if (!equalHex(hash, expected)) {
    return { ok: false, reason: 'initData signature does not match' };
  }

  // A valid signature is forever without this: anyone who captures initData
  // could replay it indefinitely.
  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, reason: 'initData has no usable auth_date' };
  }

  const ageSeconds = Math.floor(now.getTime() / 1000) - authDate;
  if (ageSeconds > MAX_AUTH_AGE_SECONDS) {
    return { ok: false, reason: 'initData has expired' };
  }

  const rawUser = params.get('user');
  if (!rawUser) {
    return { ok: false, reason: 'initData has no user' };
  }

  let parsed: { id?: unknown; first_name?: unknown; username?: unknown };
  try {
    parsed = JSON.parse(rawUser);
  } catch {
    return { ok: false, reason: 'initData user is not valid JSON' };
  }

  if (typeof parsed.id !== 'number' && typeof parsed.id !== 'string') {
    return { ok: false, reason: 'initData user has no id' };
  }

  return {
    ok: true,
    user: {
      id: BigInt(parsed.id),
      firstName: typeof parsed.first_name === 'string' ? parsed.first_name : null,
      username: typeof parsed.username === 'string' ? parsed.username : null,
    },
  };
}
