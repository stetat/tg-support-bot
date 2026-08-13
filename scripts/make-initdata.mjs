/**
 * Builds a validly signed initData string, the way Telegram would.
 *
 * Carries a `signature` field on purpose. That field belongs to Telegram's
 * separate Ed25519 scheme, and #10 shipped a verifier that excluded it from the
 * HMAC input — which matched every fixture we generated ourselves, because our
 * fixtures had no signature either, and failed against the first real session.
 * A fixture without one cannot catch that, so this one always has it.
 *
 * Usage: node scripts/make-initdata.mjs <telegramId> [ageSeconds]
 * Needs BOT_TOKEN in the environment.
 */

import crypto from 'node:crypto';

const token = process.env.BOT_TOKEN;
if (!token) {
  console.error('BOT_TOKEN is not set');
  process.exit(1);
}

const id = Number(process.argv[2] ?? 111111111);
const ageSeconds = Number(process.argv[3] ?? 0);

const fields = {
  auth_date: String(Math.floor(Date.now() / 1000) - ageSeconds),
  chat_instance: '6758425570648462345',
  chat_type: 'sender',
  // Telegram's Ed25519 signature. We are not forging a valid one — it only has
  // to be present, because the HMAC counts it as a field like any other.
  signature: 'AAAAtest_signature_placeholder_not_verified_by_the_hmac_path',
  user: JSON.stringify({ id, first_name: 'Fixture', username: 'fixture' }),
};

const checkString = Object.keys(fields)
  .sort()
  .map((k) => `${k}=${fields[k]}`)
  .join('\n');

const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
const hash = crypto.createHmac('sha256', secret).update(checkString).digest('hex');

const params = new URLSearchParams(fields);
params.set('hash', hash);
process.stdout.write(params.toString());
