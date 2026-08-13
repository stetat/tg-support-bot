# Telegram Support Bot

Customer support over Telegram. Users write to a bot, operators answer them
from a Telegram Mini App.

Three services, a database and a tunnel, all started by one
`docker compose up`.

| Service       | Runtime       | Port | Role                                 |
| ------------- | ------------- | ---- | ------------------------------------ |
| `api/`        | Node.js 20    | 3000 | Express + Prisma + Socket.IO backend |
| `bot/`        | Python 3.12   | —    | python-telegram-bot, talks to users  |
| `frontend/`   | Node.js 20    | 5173 | React + Vite mini app for operators  |
| `postgres`    | PostgreSQL 16 | 5432 | Data store                           |
| `cloudflared` | —             | —    | Public HTTPS for the mini app        |

## How it works

A user writes to the bot. The bot forwards the text to the API, which opens a
chat or appends to the user's open one. Operators see it in the mini app,
take it, and reply — the API delivers those replies to Telegram itself,
holding the bot token, so there is no channel back into the bot.

A chat is `OPEN`, then `IN_PROGRESS` once an operator takes it, then `CLOSED`.
Only one operator holds a chat at a time; every transition is written under a
condition, so two operators racing for the same chat cannot both win. Closed
chats are read-only, and the next message from that user opens a new chat.

Operators see new chats, messages and status changes over a websocket, without
polling or reloading.

## Prerequisites

- Docker Desktop (or Docker Engine with the Compose plugin)
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

A tunnel for the mini app is not a prerequisite — `docker compose` starts one
for you. See [Opening the mini app](#opening-the-mini-app).

## Setup

1. Copy the env template and fill it in:

   ```bash
   cp .env.example .env
   ```

2. Get a bot token: open [@BotFather](https://t.me/BotFather), send
   `/newbot`, follow the prompts, paste the token into `BOT_TOKEN`.

3. Set `JWT_SECRET` and `INTERNAL_API_KEY` to any two random strings.

4. Put your own Telegram id into `OPERATOR_IDS` — see
   [Adding operators](#adding-operators).

5. Start everything:

   ```bash
   docker compose up --build
   ```

   - API health check: <http://localhost:3000/health>
   - Mini app in a plain browser tab: <http://localhost:5173>

Nothing else is needed: migrations run and operators are seeded as the API
container starts, both idempotent, so a fresh volume needs no manual step.

The bot idles instead of crashing while `BOT_TOKEN` is empty, so step 5 works
before you finish step 2.

To open the app in a plain browser tab rather than inside Telegram, see
[Working without Telegram](#working-without-telegram).

## Adding operators

`OPERATOR_IDS` is a comma-separated allowlist of Telegram user ids. Anyone not
on the list is refused by the mini app.

To find your id, message [@userinfobot](https://t.me/userinfobot). Then:

```
OPERATOR_IDS=123456789,987654321
```

Restart the API after editing: `docker compose restart api`.

## Opening the mini app

Telegram only opens mini apps over public HTTPS, so the stack ships a
`cloudflared` service that tunnels the frontend. It needs no Cloudflare
account and no domain.

1. Start the stack. The tunnel comes up with it and prints its address:

   ```bash
   docker compose logs cloudflared | grep trycloudflare.com
   ```

   You are looking for a line like
   `https://dealing-try-baseline-stress.trycloudflare.com`.

2. In BotFather: `/mybots` → your bot → *Bot Settings* → *Menu Button* → paste
   that URL.

3. Note the same URL in `WEBAPP_URL` in `.env`. Nothing reads it at runtime —
   Telegram stores the real setting — but keeping it in step is how you tell
   later whether the button still points at a live tunnel.

4. Open the bot in Telegram and tap the menu button.

One tunnel is enough for everything: the API and the websocket are reached
through the mini app's own origin, proxied by the Vite dev server.

> **The address changes every time `cloudflared` restarts.** A quick tunnel is
> anonymous and therefore temporary, and the button in BotFather keeps pointing
> at the address you pasted — so after a restart the app stops opening with no
> obvious reason. Repeat steps 1–3 with the new URL.
>
> To see what Telegram currently has stored:
>
> ```bash
> curl -s "https://api.telegram.org/bot$BOT_TOKEN/getChatMenuButton"
> ```

## Working without Telegram

`initData` only exists inside Telegram, so the mini app cannot authenticate in
an ordinary browser tab. For local work — and to drive two operators in two
tabs — set `DEV_AUTH=1`, which opens `POST /auth/dev`: it issues a session for
any id on `OPERATOR_IDS` without `initData`.

```bash
DEV_AUTH=1 docker compose up -d
```

Then open <http://localhost:5173> and sign in with an operator id. The
verification scripts below need the same flag.

Keep it at `0` anywhere the API is reachable by anyone else: it is a way past
authentication, which is why it is a separate route behind a separate switch
rather than a fallback hidden inside the auth code.

## Verifying it works

Three suites, all run against the live stack with `DEV_AUTH=1`:

| Script                       | Covers                                            |
| ---------------------------- | ------------------------------------------------- |
| `bash scripts/smoke-api.sh`  | 22 steps: auth, the chat lifecycle, every refusal  |
| `bash scripts/smoke-bot.sh`  | What the bot tells a user when forwarding fails    |
| `bash scripts/race-api.sh`   | Concurrency: claim, release, close and replies     |

`smoke-api.sh` walks a chat from the webhook through claim, reply, release,
close and read-only, checking the status code at each step, including a forged
`initData`, a stranger's token and an expired one.

`race-api.sh` is the one worth running twice. It fires simultaneous requests
and asserts on how many won: eight operators claiming one chat leave exactly
one winner, a release racing a close leaves the chat in one state, and a reply
racing a release is either stored or refused but never orphaned. These windows
are milliseconds wide and cannot be reproduced by hand.

## Environment variables

| Variable           | Purpose                                            |
| ------------------ | -------------------------------------------------- |
| `BOT_TOKEN`        | Bot token from BotFather                            |
| `OPERATOR_IDS`     | Comma-separated Telegram ids allowed to operate     |
| `JWT_SECRET`       | Signs operator session tokens                       |
| `INTERNAL_API_KEY` | Shared secret for bot → API internal routes         |
| `DATABASE_URL`     | Postgres connection string                          |
| `DEV_AUTH`         | `1` opens the browser login. Local only, default `0`|
| `WEBAPP_URL`       | A note of the URL bound in BotFather; unused at run |

`.env` is gitignored. Never commit it.

## Development

Source directories are bind-mounted into the containers, so edits reload
without a rebuild. Rebuild after changing dependencies **or the Prisma
schema**:

```bash
docker compose up --build
```

The schema is mounted, but the Prisma client is generated when the image is
built. Edit `schema.prisma` without rebuilding and the API keeps using the old
client — queries fail with `Unknown field ... for include statement`, which
reads like a broken migration rather than a stale container.

## Workflow

Every change goes through a GitHub issue: `/pplan` → `/work` → `/verify` →
`/ship`. See [AGENTS.md](./AGENTS.md).
