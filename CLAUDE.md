# CLAUDE.md

Read AGENTS.md and AGENT_OPERATING_RULES.md first — they are binding.

## Project: Telegram Support Bot

Monorepo structure: `bot/` (Python), `api/` (Node.js/Express/Prisma), `frontend/` (React/Vite Telegram Mini App).

All services run via `docker-compose up`.

## Workflow Commands

All work flows through GitHub Issues. Every commit references `#N`.
Branch naming: `feature/N-slug` from `dev`.
Issue text in Russian. Code/commits in English.

### /pplan N
1. Read issue #N with `gh issue view N`
2. Write a checklist plan into the issue body (Russian) with `gh issue edit N --body "..."`
3. Move card to Ready: `bash scripts/agent/board.sh N ready`
4. NO CODE in this step. Output: the plan, then say "Next: /work N"

### /work N
1. Verify no open blockers. Refuse if plan has TBDs.
2. `git checkout dev && git pull origin dev`
3. `git checkout -b feature/N-slug`
4. Move card: `bash scripts/agent/board.sh N in-progress`
5. Implement. Local commits every ~3 meaningful edits. Every commit: `Refs #N`.
6. Do NOT push. Output: summary of what was done, then say "Next: /verify N"

### /verify N
1. Run lints, type checks, build for each changed service
2. Run `bash scripts/agent/check-secrets.sh` on staged files
3. Test manually or with tests
4. Write results to `.agent/verify-status-N.json`
5. Output: pass/fail with details. If pass: "Next: /ship N"

### /ship N
1. Refuse if verify-status-N.json doesn't show pass for current HEAD
2. `bash scripts/agent/ship.sh` (pushes branch + fast-forwards dev)
3. Move card: `bash scripts/agent/board.sh N done`
4. Close issue: `gh issue close N`
5. Check off completed subtasks in the issue body
6. Output: "Shipped #N"

### /do-all N
Run /pplan → /work → /verify → /ship in sequence for small fixes only.

## Services

| Service    | Runtime       | Port | Notes                        |
|------------|---------------|------|------------------------------|
| `api/`     | Node.js 20    | 3000 | Express + Prisma + Socket.IO |
| `bot/`     | Python 3.12   | —    | python-telegram-bot          |
| `frontend/`| Node.js 20    | 5173 | React + Vite + Tailwind      |
| `postgres` | PostgreSQL 16 | 5432 | Docker only                  |

## Conventions
- Conventional Commits: feat/fix/test/chore/refactor/docs. Scopes: api, bot, web.
- Subject ≤50 chars. Body references #N.
- Never commit .env, tokens, keys, .db files.
- One ticket = one branch = one feature/fix.