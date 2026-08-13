/**
 * Concurrency checks for the chat state machine.
 *
 * The windows these guard are milliseconds wide, so they cannot be reproduced
 * by clicking; "looks right" is not a check. Each case fires real requests at
 * the same instant and asserts on how many won.
 *
 * Creates its own chats and never reuses ids between runs — the lesson from #6,
 * where a suite that depended on leftover state failed for reasons unrelated to
 * the code.
 *
 * Usage: node scripts/race-api.mjs   (stack up, DEV_AUTH=1 on the api service)
 */

const API = process.env.API_URL ?? 'http://localhost:3000';
const INTERNAL_KEY = process.env.INTERNAL_API_KEY ?? '';
const OP1 = 111111111;
const OP2 = 222222222;

const failures = [];

async function token(telegramId) {
  const res = await fetch(`${API}/auth/dev`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ telegramId }),
  });
  if (!res.ok) {
    throw new Error(`dev login failed (${res.status}) — is DEV_AUTH=1 set on the api service?`);
  }
  return (await res.json()).token;
}

/** A fresh OPEN chat, owned by nobody, unique to this call. */
async function freshChat() {
  const user = 900_000_000 + Math.floor(Math.random() * 90_000_000);
  const res = await fetch(`${API}/webhook/user-message`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-key': INTERNAL_KEY },
    body: JSON.stringify({
      telegramUserId: user,
      telegramChatId: user,
      text: 'race fixture',
    }),
  });
  if (!res.ok) {
    throw new Error(`could not seed a chat (${res.status})`);
  }
  return (await res.json()).chat.id;
}

const post = (path, tok, body) =>
  fetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tok}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

const getChat = async (id, tok) =>
  (await (await fetch(`${API}/chats/${id}`, { headers: { Authorization: `Bearer ${tok}` } })).json())
    .chat;

function check(label, ok, detail) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) {
    failures.push(label);
  }
}

/** N operators lunge at the same open chat. Exactly one may win. */
async function concurrentClaims(tokens, racers) {
  const id = await freshChat();
  const results = await Promise.all(
    Array.from({ length: racers }, (_, i) => post(`/chats/${id}/claim`, tokens[i % tokens.length])),
  );
  const codes = results.map((r) => r.status);
  const won = codes.filter((c) => c === 200).length;
  const lost = codes.filter((c) => c === 409).length;
  check(
    `${racers} concurrent claims leave exactly one winner`,
    won === 1 && lost === racers - 1,
    `200×${won}, 409×${lost}`,
  );
}

/** Release and close at the same moment: the chat must land in one state. */
async function releaseVersusClose(tok) {
  const id = await freshChat();
  await post(`/chats/${id}/claim`, tok);

  const [release, close] = await Promise.all([
    post(`/chats/${id}/release`, tok),
    post(`/chats/${id}/close`, tok),
  ]);

  const chat = await getChat(id, tok);
  const winners = [release.status, close.status].filter((c) => c === 200).length;

  check(
    'release racing close leaves one winner',
    winners === 1,
    `release ${release.status}, close ${close.status}`,
  );
  check(
    'the chat is not both closed and released',
    (chat.status === 'CLOSED' && chat.operator !== null) ||
      (chat.status === 'OPEN' && chat.operator === null),
    `status ${chat.status}, operator ${chat.operator ? chat.operator.name : 'none'}`,
  );
}

/** A reply must never land in a chat we have just let go of. */
async function messageVersusRelease(tok) {
  const id = await freshChat();
  await post(`/chats/${id}/claim`, tok);

  const [send, release] = await Promise.all([
    post(`/chats/${id}/messages`, tok, { text: 'racing the release' }),
    post(`/chats/${id}/release`, tok),
  ]);

  const chat = await getChat(id, tok);
  const stored = chat.messages.some((m) => m.text === 'racing the release');

  check(
    'a reply is either accepted or refused, never orphaned',
    (send.status === 201 && stored) || (send.status !== 201 && !stored),
    `send ${send.status}, release ${release.status}, stored ${stored}`,
  );
}

/** A transfer racing a release: the chat must end up in exactly one place. */
async function transferVersusRelease(tok) {
  const id = await freshChat();
  await post(`/chats/${id}/claim`, tok);

  const [transfer, release] = await Promise.all([
    post(`/chats/${id}/transfer`, tok, { operatorId: 2 }),
    post(`/chats/${id}/release`, tok),
  ]);

  const chat = await getChat(id, tok);
  const winners = [transfer.status, release.status].filter((c) => c === 200).length;

  check(
    'transfer racing release leaves one winner',
    winners === 1,
    `transfer ${transfer.status}, release ${release.status}`,
  );
  check(
    'the chat is either handed over or released, not both',
    (chat.status === 'IN_PROGRESS' && chat.operator !== null) ||
      (chat.status === 'OPEN' && chat.operator === null),
    `status ${chat.status}, operator ${chat.operator ? chat.operator.name : 'none'}`,
  );
}

/** Two tabs of the same operator closing at once. */
async function doubleClose(tok) {
  const id = await freshChat();
  await post(`/chats/${id}/claim`, tok);

  const results = await Promise.all([
    post(`/chats/${id}/close`, tok),
    post(`/chats/${id}/close`, tok),
  ]);
  const codes = results.map((r) => r.status);
  const won = codes.filter((c) => c === 200).length;

  check('two simultaneous closes leave one winner', won === 1, `codes ${codes.join(', ')}`);
}

const [tok1, tok2] = [await token(OP1), await token(OP2)];

for (const round of [1, 2, 3]) {
  console.log(`\n--- round ${round} ---`);
  await concurrentClaims([tok1, tok2], 2);
  await concurrentClaims([tok1, tok2], 8);
  await releaseVersusClose(tok1);
  await messageVersusRelease(tok1);
  await transferVersusRelease(tok1);
  await doubleClose(tok1);
}

console.log('');
if (failures.length) {
  console.log(`${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('all races behaved');
