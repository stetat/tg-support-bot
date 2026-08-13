#!/usr/bin/env bash
# Concurrency checks for the chat state machine. Reads secrets from .env and
# never prints them.
#
# Needs DEV_AUTH=1 on the api service, like the smoke suite:
#   DEV_AUTH=1 docker compose up -d api
#
# Usage: bash scripts/race-api.sh   (requires the compose stack to be up)
set -eu
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
set -a
. "$ROOT/.env"
set +a

node "$ROOT/scripts/race-api.mjs"
