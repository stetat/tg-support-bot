# Telegram Support Bot

Customer support over Telegram. Users write to a bot, operators answer them
from a Telegram Mini App.

Three services plus a database, all started by one `docker compose up`.

| Service     | Runtime       | Port | Role                                     |
| ----------- | ------------- | ---- | ---------------------------------------- |
| `api/`      | Node.js 20    | 3000 | Express + Prisma + Socket.IO backend     |
| `bot/`      | Python 3.12   | —    | python-telegram-bot, talks to users      |
| `frontend/` | Node.js 20    | 5173 | React + Vite mini app for operators      |
| `postgres`  | PostgreSQL 16 | 5432 | Data store                               |

## Status

Scaffold. Services start and answer health checks; support logic is being
built ticket by ticket — see issue #1 for the plan.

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

4. Start everything:

   ```bash
   docker compose up --build
   ```

   - API health check: <http://localhost:3000/health>
   - Mini app in a plain browser tab: <http://localhost:5173>

The bot idles instead of crashing while `BOT_TOKEN` is empty, so step 4 works
before you finish step 2.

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

2. Put that URL into `WEBAPP_URL` in `.env`.

3. In BotFather: `/mybots` → your bot → *Bot Settings* → *Menu Button* → paste
   the same URL.

4. Open the bot in Telegram and tap the menu button.

One tunnel is enough for everything: the API and the websocket are reached
through the mini app's own origin, proxied by the Vite dev server.

> **The address changes every time `cloudflared` restarts.** A quick tunnel is
> anonymous and therefore temporary. After a restart, repeat steps 1–3 with the
> new URL. Nothing else in the project hardcodes it.

## Environment variables

| Variable           | Purpose                                             |
| ------------------ | --------------------------------------------------- |
| `BOT_TOKEN`        | Bot token from BotFather                             |
| `OPERATOR_IDS`     | Comma-separated Telegram ids allowed to operate      |
| `JWT_SECRET`       | Signs operator session tokens                        |
| `WEBAPP_URL`       | Public https URL of the mini app                     |
| `INTERNAL_API_KEY` | Shared secret for bot → API internal routes          |
| `DATABASE_URL`     | Postgres connection string                           |

`.env` is gitignored. Never commit it.

## Development

Source directories are bind-mounted into the containers, so edits reload
without a rebuild. Rebuild only after changing dependencies:

```bash
docker compose up --build
```

## Workflow

Every change goes through a GitHub issue: `/pplan` → `/work` → `/verify` →
`/ship`. See [AGENTS.md](./AGENTS.md).
