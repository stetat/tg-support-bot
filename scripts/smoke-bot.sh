#!/usr/bin/env bash
# Smoke test for the bot's forwarding handler. Runs bot/smoke.py in a throwaway
# bot container so it talks to the real API over the compose network; compose
# supplies API_URL and INTERNAL_API_KEY, so no secret is handled here.
#
# Usage: bash scripts/smoke-bot.sh   (requires the compose stack to be up)
set -eu
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

docker compose run --rm --no-deps bot python smoke.py
