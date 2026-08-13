#!/usr/bin/env bash
# Smoke test for the chat API: walks the whole chat lifecycle and the
# rejection paths. Reads secrets from .env and never prints them.
#
# Needs DEV_AUTH=1 on the api service to mint operator tokens without Telegram:
#   DEV_AUTH=1 docker compose up -d api
#
# Usage: bash scripts/smoke-api.sh   (requires the compose stack to be up)
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
set -a
. "$ROOT/.env"
set +a

API=http://localhost:3000
OP1=111111111
OP2=222222222
# A fresh user per run. Reusing one id made the suite depend on how the last
# run left that user's chat: the webhook appends to any chat that is not
# CLOSED, so a leftover IN_PROGRESS one meant step 2 opened nothing and every
# step that needed an OPEN chat collapsed into 404.
USER_ID=$(( 555000000 + ($$ % 1000000) ))

req() { # method url [header...] -- prints "STATUS body"
  local method=$1 url=$2; shift 2
  curl -s -o /tmp/body.$$ -w '%{http_code}' -X "$method" "$url" "$@"
  echo " $(cat /tmp/body.$$)"
  rm -f /tmp/body.$$
}

say() { echo; echo "== $1"; }

token_for() { # telegram id -> bare JWT
  curl -s -X POST "$API/auth/dev" -H 'Content-Type: application/json' \
    -d "{\"telegramId\":$1}" \
    | grep -o '"token":"[^"]*"' | cut -d'"' -f4
}

say "1. webhook without key -> expect 401"
req POST "$API/webhook/user-message" -H 'Content-Type: application/json' \
  -d "{\"telegramUserId\":$USER_ID,\"telegramChatId\":$USER_ID,\"text\":\"hi\"}"

say "2. webhook with key -> expect 201"
req POST "$API/webhook/user-message" -H 'Content-Type: application/json' \
  -H "x-internal-key: $INTERNAL_API_KEY" \
  -d "{\"telegramUserId\":$USER_ID,\"telegramChatId\":$USER_ID,\"text\":\"my order is late\",\"username\":\"tester\",\"firstName\":\"Test\"}"

say "3. webhook empty text -> expect 400"
req POST "$API/webhook/user-message" -H 'Content-Type: application/json' \
  -H "x-internal-key: $INTERNAL_API_KEY" \
  -d "{\"telegramUserId\":$USER_ID,\"telegramChatId\":$USER_ID,\"text\":\"   \"}"

say "4. dev login for an allowlisted operator -> expect 200"
req POST "$API/auth/dev" -H 'Content-Type: application/json' -d "{\"telegramId\":$OP1}"

say "5. dev login for a stranger -> expect 403"
req POST "$API/auth/dev" -H 'Content-Type: application/json' -d '{"telegramId":999999999}'

say "6. forged initData -> expect 401"
req POST "$API/auth/validate" -H 'Content-Type: application/json' \
  -d '{"initData":"user=%7B%22id%22%3A111111111%7D&auth_date=1&hash=deadbeef"}'

# The fixture carries a `signature` field, like a real Telegram payload. Without
# one this step passes even when the verifier drops signature from the HMAC —
# which is exactly how that bug reached a live session in #10.
INIT_OK=$(node "$ROOT/scripts/make-initdata.mjs" "$OP1" 0)
say "7. correctly signed initData -> expect 200"
req POST "$API/auth/validate" -H 'Content-Type: application/json' \
  --data-raw "{\"initData\":\"$INIT_OK\"}"

INIT_OLD=$(node "$ROOT/scripts/make-initdata.mjs" "$OP1" 172800)
say "8. signed but stale initData -> expect 401"
req POST "$API/auth/validate" -H 'Content-Type: application/json' \
  --data-raw "{\"initData\":\"$INIT_OLD\"}"

TOKEN1=$(token_for $OP1)
TOKEN2=$(token_for $OP2)
if [ -z "$TOKEN1" ] || [ -z "$TOKEN2" ]; then
  echo
  echo "could not mint operator tokens — is DEV_AUTH=1 set on the api service?" >&2
  exit 1
fi
AUTH1="Authorization: Bearer $TOKEN1"
AUTH2="Authorization: Bearer $TOKEN2"

say "9. list chats without a token -> expect 401"
req GET "$API/chats"

say "10. list chats with a garbage token -> expect 401"
req GET "$API/chats" -H 'Authorization: Bearer not-a-token'

say "11. list chats -> expect 200"
req GET "$API/chats" -H "$AUTH1"

say "12. list chats with a limit -> expect 200, at most 2 rows"
req GET "$API/chats?limit=2" -H "$AUTH1"

say "13. an absurd limit is clamped, not obeyed -> expect 200"
req GET "$API/chats?limit=100000" -H "$AUTH1"

# Sorted by last activity, and step 2 just wrote to this run's own chat, so
# the newest OPEN one is ours.
CHAT_ID=$(curl -s "$API/chats?status=OPEN" -H "$AUTH1" \
  | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)

if [ -z "$CHAT_ID" ]; then
  echo
  echo "no OPEN chat to test against — the webhook in step 2 should have made one" >&2
  exit 1
fi
echo "chat under test: $CHAT_ID (user $USER_ID)"

say "14. chat detail -> expect 200"
req GET "$API/chats/$CHAT_ID" -H "$AUTH1"

say "15. missing chat -> expect 404"
req GET "$API/chats/999999" -H "$AUTH1"

say "16. claim without a token -> expect 401"
req POST "$API/chats/$CHAT_ID/claim"

say "17. claim by operator 1 -> expect 200"
req POST "$API/chats/$CHAT_ID/claim" -H "$AUTH1"

say "18. claim again by operator 2 -> expect 409"
req POST "$API/chats/$CHAT_ID/claim" -H "$AUTH2"

say "19. operator 2 writes into a foreign chat -> expect 403"
req POST "$API/chats/$CHAT_ID/messages" -H 'Content-Type: application/json' \
  -H "$AUTH2" -d '{"text":"hijack"}'

say "20. operator 1 writes -> expect 201"
req POST "$API/chats/$CHAT_ID/messages" -H 'Content-Type: application/json' \
  -H "$AUTH1" -d '{"text":"looking into it"}'

# Transfer hands the chat to a named colleague; these four leave it back with
# operator 1, so the lifecycle below is unaffected.
say "21. transfer to yourself -> expect 400"
req POST "$API/chats/$CHAT_ID/transfer" -H 'Content-Type: application/json'   -H "$AUTH1" -d '{"operatorId":1}'

say "22. transfer by a non-holder -> expect 403"
req POST "$API/chats/$CHAT_ID/transfer" -H 'Content-Type: application/json'   -H "$AUTH2" -d '{"operatorId":1}'

say "23. operator 1 transfers to operator 2 -> expect 200"
req POST "$API/chats/$CHAT_ID/transfer" -H 'Content-Type: application/json'   -H "$AUTH1" -d '{"operatorId":2}'

say "24. operator 2 transfers it back -> expect 200"
req POST "$API/chats/$CHAT_ID/transfer" -H 'Content-Type: application/json'   -H "$AUTH2" -d '{"operatorId":1}'

say "25. operator 2 closes a foreign chat -> expect 403"
req POST "$API/chats/$CHAT_ID/close" -H "$AUTH2"

say "26. operator 1 releases -> expect 200, back to OPEN"
req POST "$API/chats/$CHAT_ID/release" -H "$AUTH1"

say "27. operator 2 claims the released chat -> expect 200"
req POST "$API/chats/$CHAT_ID/claim" -H "$AUTH2"

say "28. operator 2 closes -> expect 200"
req POST "$API/chats/$CHAT_ID/close" -H "$AUTH2"

say "29. write into a closed chat -> expect 409"
req POST "$API/chats/$CHAT_ID/messages" -H 'Content-Type: application/json' \
  -H "$AUTH2" -d '{"text":"still here?"}'

say "30. same user writes again -> expect 201 and chatCreated true"
req POST "$API/webhook/user-message" -H 'Content-Type: application/json' \
  -H "x-internal-key: $INTERNAL_API_KEY" \
  -d "{\"telegramUserId\":$USER_ID,\"telegramChatId\":$USER_ID,\"text\":\"new problem\"}"
