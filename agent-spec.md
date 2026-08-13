# Agent Spec: Telegram Support Bot System

## Context

You are building a **Telegram customer support system** as a test assignment. The evaluation weighs **process and workflow (35%)** above all else, followed by operator UX (25%), multi-operator safety (20%), working E2E (15%), and design (5%).

This means: every piece of work MUST flow through GitHub Issues with visible planning, subtasks, decisions, and outcomes. Code without an issue trail is considered a weak result.

---

## System Overview

Three independent services:

| Service | Tech | Purpose |
|---------|------|---------|
| **Bot** | Python + python-telegram-bot | User-facing Telegram bot for submitting support requests |
| **API** | Node.js + Express + Prisma + PostgreSQL | Central backend: auth, chat management, messages, WebSocket |
| **Frontend** | React + Vite (Telegram Mini App) | Operator-only interface: chat list, conversation view, claim/lock |

All three run locally via `docker-compose up`.

---

## GitHub Workflow — CRITICAL

### Repository Setup (do first)

1. Create a GitHub repository `telegram-support-bot`.
2. Go to the repo's **Projects** tab → create a project linked to the repo with **Board (kanban)** layout.
3. Columns: `Backlog`, `In Progress`, `Done`.

### Issue Discipline

Every unit of work gets an issue. Every issue follows this template:

```markdown
## Goal
<What this issue accomplishes>

## Plan
- [ ] Subtask 1
- [ ] Subtask 2
- [ ] Subtask 3

## Key Decisions
<Record architectural or design choices made during implementation>

## Outcome
<What was actually shipped, any deviations from plan>
```

**Granularity rule:** Don't create one mega-issue for "build the API." Don't create an issue for every single file. Aim for issues that represent 1–3 hours of focused work — a feature, a subsystem, an integration point.

### Workflow Commands

Use this cycle for every issue:

1. `/pplan` — produce the plan, write subtasks in the issue
2. `/work` — implement against the plan
3. `/verify` — run lints, tests, manual checks; update the issue with results
4. `/ship` — commit, push, close the issue, move card to Done

For trivial fixes (typos, small bugs found during verify): use `/do-all` and reference the parent issue.

---

## Architecture Decisions (record these in Issue #1)

- **Database:** PostgreSQL via Docker, Prisma ORM
- **Real-time:** WebSocket (socket.io) for operator miniapp ↔ API
- **Bot → API communication:** REST calls from bot to API when user sends a message
- **API → Bot communication:** REST call or direct bot API call when operator replies (API holds the bot token and calls Telegram's sendMessage)
- **Auth:** Telegram `initData` validation (HMAC-SHA256) — operators are identified by Telegram user ID checked against an allowlist in env/config
- **Chat statuses:** `open` → `in_progress` → `closed`
- **Claim/lock:** A chat can only be assigned to one operator at a time. Claiming sets `operator_id` + status `in_progress`. Other operators see it as locked. Release/close returns it.

---

## Issue Breakdown

Create these issues in order. Each issue should be created BEFORE starting work on it, and updated DURING and AFTER work.

### Issue #1: Project Setup & Architecture Doc

**Goal:** Initialize monorepo, Docker infrastructure, document architecture.

Plan:
- Initialize repo structure: `/bot`, `/api`, `/frontend`, `docker-compose.yml`
- Create `docker-compose.yml` with services: `postgres`, `api`, `bot`, `frontend`
- Write architecture decision record in issue body
- Create `.env.example` with all required variables
- Write root `README.md` with local setup instructions (even if incomplete — will finalize later)
- Push initial scaffold

### Issue #2: Database Schema & API Foundation

**Goal:** Set up Prisma schema, seed script, and core API routes.

Plan:
- Design Prisma schema:
  - `Chat` (id, telegram_user_id, telegram_chat_id, status enum [OPEN, IN_PROGRESS, CLOSED], operator_id nullable, created_at, updated_at)
  - `Message` (id, chat_id FK, sender_type enum [USER, OPERATOR], text, created_at)
  - `Operator` (id, telegram_id, name, created_at)
- Run migrations
- Seed: insert 1-2 test operators into allowlist
- Implement core REST endpoints:
  - `GET /chats` — list chats (filterable by status)
  - `GET /chats/:id` — chat detail with messages
  - `POST /chats/:id/messages` — operator sends message
  - `POST /chats/:id/claim` — claim a chat (set operator, status → in_progress)
  - `POST /chats/:id/release` — release claim
  - `POST /chats/:id/close` — close chat
  - `POST /webhook/message` — bot calls this when user sends a message
- Add request validation (zod)
- Implement claim/lock logic: claim fails with 409 if already claimed by another operator

### Issue #3: Telegram Bot

**Goal:** Working bot that forwards user messages to API and relays operator replies back.

Plan:
- `/start` handler: greet user, create chat in API via `POST /webhook/message` or a dedicated `POST /chats` endpoint
- Message handler: forward every user text message to API (`POST /webhook/message` with telegram_user_id, text)
- Expose an internal endpoint or callback mechanism for API to send operator replies back to user (simplest: API calls Telegram Bot API directly using the bot token)
- Handle edge cases: user sends message before /start, user sends media (reply with "text only" notice)
- Test: send messages, verify they appear in DB

### Issue #4: Operator Mini App — Chat List & Auth

**Goal:** Working miniapp shell with Telegram WebApp auth and chat list view.

Plan:
- Scaffold React + Vite app with Tailwind CSS
- Integrate Telegram WebApp SDK (`@twa-dev/sdk` or vanilla `window.Telegram.WebApp`)
- On load: extract `initData`, send to API for validation (`POST /auth/validate`)
- API auth endpoint: validate HMAC-SHA256 of initData using bot token, check if telegram_id is in operator allowlist, return JWT or session token
- Chat list page: fetch `GET /chats`, display as cards with status badges
- Filter/tab: Open | In Progress | Closed (or My Chats)
- Show key info per chat: user identifier, last message preview, timestamp, status, assigned operator

### Issue #5: Operator Mini App — Conversation View & Messaging

**Goal:** Operators can view and send messages within a chat.

Plan:
- Chat detail view: click a chat → see full message history
- Message input: text field + send button
- Send message: `POST /chats/:id/messages` → on success, append to local state
- Claim button: if chat is `open`, show "Take this chat" → `POST /chats/:id/claim`
- If chat is claimed by another operator, show locked state (read-only, show who owns it)
- Close button: operator can close a resolved chat
- Auto-scroll to latest message
- Responsive layout matching Telegram miniapp viewport

### Issue #6: Real-Time Updates (WebSocket)

**Goal:** Operators see new messages and status changes in real time without polling.

Plan:
- Add socket.io to API
- On new user message (webhook): emit to all connected operators
- On operator claim/release/close: broadcast updated chat status
- Frontend: connect to WebSocket on mount, update chat list and conversation view reactively
- Handle reconnection gracefully
- Test: two browser tabs as two operators, verify real-time sync

### Issue #7: Multi-Operator Safety & Edge Cases

**Goal:** Ensure claim/lock is robust, no race conditions, good UX for conflicts.

Plan:
- API: add DB-level locking on claim (use Prisma transaction with optimistic or pessimistic lock)
- Test concurrent claims: two operators click "Take" at the same time — only one succeeds
- Frontend: if claim fails (409), show toast/alert "Chat already taken by [operator]"
- Operator can only send messages in chats they've claimed
- Closed chats are read-only for everyone
- Release: operator can unclaim, chat returns to `open`

### Issue #8: Polish, README, E2E Verification

**Goal:** Final polish, complete documentation, verify full flow works.

Plan:
- Walk through full E2E: user /start → sends message → operator sees it → claims → replies → user receives reply → operator closes
- Fix any bugs found during walkthrough
- Finalize `README.md`:
  - Prerequisites (Docker, Telegram bot token, ngrok/localtunnel for testing)
  - Step-by-step local setup
  - How to add operators to allowlist
  - How to open the miniapp (BotFather → Menu Button or inline button)
- Clean up code: remove console.logs, add minimal comments
- Record a short demo or add screenshots to README (optional but nice)

---

## Subagent Workflow

For complex issues, spawn focused subagents:

### When to Use Subagents

- **Issue #2** (DB + API): One subagent for schema design + migrations, another for route implementation
- **Issue #4** (Auth + Frontend): One subagent for the auth flow (API endpoint + HMAC validation), another for the React scaffold + chat list UI
- **Issue #6** (WebSocket): One subagent for backend socket.io integration, another for frontend socket.io client integration

### Subagent Pattern

When working on a complex issue:

```
PARENT AGENT (orchestrator):
  1. Read the issue plan
  2. Identify parallelizable subtasks
  3. Spawn subagent A: "Implement Prisma schema and migrations for the chat/message/operator models. Schema details: [paste from plan]"
  4. Spawn subagent B: "Implement Express routes for chat CRUD and claim/lock. Assume schema is: [paste model names and fields]"
  5. Integrate outputs
  6. Run /verify
  7. Update issue with outcome
```

Each subagent should:
- Work on a clearly scoped subtask
- Not overlap with the other subagent's files
- Produce working, tested code for its piece

### File Ownership Per Subagent (example for Issue #2)

| Subagent | Files |
|----------|-------|
| Schema subagent | `api/prisma/schema.prisma`, `api/prisma/seed.ts`, migration files |
| Routes subagent | `api/src/routes/chats.ts`, `api/src/routes/webhook.ts`, `api/src/middleware/auth.ts` |

---

## Technical Specifications

### API Endpoints

```
POST   /auth/validate          — validate Telegram initData, return JWT
GET    /chats                  — list chats (?status=open&operator_id=me)
GET    /chats/:id              — chat with messages
POST   /chats/:id/claim        — claim chat (requires auth)
POST   /chats/:id/release      — release chat (requires auth, must be current operator)
POST   /chats/:id/close        — close chat (requires auth, must be current operator)
POST   /chats/:id/messages     — send message as operator (requires auth + claimed)
POST   /webhook/user-message   — bot posts user messages here (internal, API-key auth)
```

### WebSocket Events

```
Server → Client:
  "chat:new"           — new chat created
  "chat:updated"       — status/operator changed
  "message:new"        — new message in any chat

Client → Server:
  "join"               — operator connects (with auth token)
```

### Chat State Machine

```
OPEN ──claim──→ IN_PROGRESS ──close──→ CLOSED
  ↑                  │
  └────release───────┘
```

- Only `OPEN` chats can be claimed
- Only the assigned operator can release or close
- `CLOSED` chats are immutable

### Docker Compose Structure

```yaml
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: support_bot
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
    ports: ["5432:5432"]
    volumes: [postgres_data:/var/lib/postgresql/data]

  api:
    build: ./api
    ports: ["3000:3000"]
    depends_on: [postgres]
    environment:
      DATABASE_URL: postgresql://postgres:postgres@postgres:5432/support_bot
      BOT_TOKEN: ${BOT_TOKEN}
      OPERATOR_IDS: ${OPERATOR_IDS}
      JWT_SECRET: ${JWT_SECRET}

  bot:
    build: ./bot
    depends_on: [api]
    environment:
      BOT_TOKEN: ${BOT_TOKEN}
      API_URL: http://api:3000

  frontend:
    build: ./frontend
    ports: ["5173:5173"]
```

### .env.example

```
BOT_TOKEN=your_telegram_bot_token
OPERATOR_IDS=123456789,987654321
JWT_SECRET=your_jwt_secret
WEBAPP_URL=https://your-ngrok-url.ngrok.io
```

---

## Operator Mini App — UI Requirements

### Chat List View
- Tabs or filters: **Open** (unclaimed) / **My Chats** (claimed by me) / **Closed**
- Each chat card shows:
  - User display name or telegram ID
  - Last message preview (truncated)
  - Timestamp of last activity
  - Status badge (color-coded)
  - Operator avatar/name if claimed
- Open chats show a prominent "Take" button directly on the card
- Sort by last activity (newest first)

### Conversation View
- Header: user info, status badge, action buttons (Release / Close)
- Message list: bubbles, user messages left-aligned, operator messages right-aligned
- Timestamps on messages
- If not claimed by current operator: input is disabled, show "Claim this chat to reply"
- If claimed by another operator: show "Handled by [Operator Name]"
- Input area: text field + send button, disabled states as described

### Design Direction
- Use Telegram's native CSS variables (`var(--tg-theme-bg-color)`, etc.) for theming
- Clean, minimal — looks native to Telegram
- Mobile-first (miniapp viewport is narrow)
- Loading states and empty states for all views

---

## Quality Checklist (run before /ship on final issue)

- [ ] `docker-compose up` starts all services with zero manual steps beyond `.env`
- [ ] User: /start → type message → message appears in operator miniapp
- [ ] Operator: claim chat → send reply → user receives it in Telegram
- [ ] Two operators: both see open chat → one claims → other sees it locked
- [ ] Concurrent claim attempt returns 409 for the loser
- [ ] Operator closes chat → chat becomes read-only → user can start a new one
- [ ] Real-time: new messages appear without page refresh
- [ ] README covers full local setup including bot token creation and ngrok
- [ ] All issues in GitHub Project have plan, subtasks, decisions, and outcome filled in
- [ ] No issue left in "In Progress" — everything is Done or explicitly deferred with a note

---

## Timeline Recommendation

| Day | Focus |
|-----|-------|
| **Day 1** | Issues #1–#3: scaffold, DB, API core, bot — get data flowing |
| **Day 2** | Issues #4–#6: miniapp with auth, messaging, real-time |
| **Day 3** | Issues #7–#8: lock hardening, polish, README, E2E demo |

If going for speed (1 day): collapse issues but keep the issue trail visible. Every commit should reference an issue number.