#!/usr/bin/env bash
# Smoke test for the chat API: walks the whole chat lifecycle and the
# rejection paths. Reads secrets from .env and never prints them.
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
USER_ID=555000111

req() { # method url [header...] -- prints "STATUS body"
  local method=$1 url=$2; shift 2
  curl -s -o /tmp/body.$$ -w '%{http_code}' -X "$method" "$url" "$@"
  echo " $(cat /tmp/body.$$)"
  rm -f /tmp/body.$$
}

say() { echo; echo "== $1"; }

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

CHAT_ID=$(curl -s "$API/chats?status=OPEN" | grep -o '"id":[0-9]*' | head -1 | cut -d: -f2)
echo "chat under test: $CHAT_ID"

say "4. list chats -> expect 200"
req GET "$API/chats"

say "5. chat detail -> expect 200"
req GET "$API/chats/$CHAT_ID"

say "6. missing chat -> expect 404"
req GET "$API/chats/999999"

say "7. claim without header -> expect 401"
req POST "$API/chats/$CHAT_ID/claim"

say "8. claim by a stranger -> expect 403"
req POST "$API/chats/$CHAT_ID/claim" -H 'x-operator-id: 999999999'

say "9. claim by operator 1 -> expect 200"
req POST "$API/chats/$CHAT_ID/claim" -H "x-operator-id: $OP1"

say "10. claim again by operator 2 -> expect 409"
req POST "$API/chats/$CHAT_ID/claim" -H "x-operator-id: $OP2"

say "11. operator 2 writes into a foreign chat -> expect 403"
req POST "$API/chats/$CHAT_ID/messages" -H 'Content-Type: application/json' \
  -H "x-operator-id: $OP2" -d '{"text":"hijack"}'

say "12. operator 1 writes -> expect 201"
req POST "$API/chats/$CHAT_ID/messages" -H 'Content-Type: application/json' \
  -H "x-operator-id: $OP1" -d '{"text":"looking into it"}'

say "13. operator 2 closes a foreign chat -> expect 403"
req POST "$API/chats/$CHAT_ID/close" -H "x-operator-id: $OP2"

say "14. operator 1 releases -> expect 200, back to OPEN"
req POST "$API/chats/$CHAT_ID/release" -H "x-operator-id: $OP1"

say "15. operator 2 claims the released chat -> expect 200"
req POST "$API/chats/$CHAT_ID/claim" -H "x-operator-id: $OP2"

say "16. operator 2 closes -> expect 200"
req POST "$API/chats/$CHAT_ID/close" -H "x-operator-id: $OP2"

say "17. write into a closed chat -> expect 409"
req POST "$API/chats/$CHAT_ID/messages" -H 'Content-Type: application/json' \
  -H "x-operator-id: $OP2" -d '{"text":"still here?"}'

say "18. same user writes again -> expect 201 and chatCreated true"
req POST "$API/webhook/user-message" -H 'Content-Type: application/json' \
  -H "x-internal-key: $INTERNAL_API_KEY" \
  -d "{\"telegramUserId\":$USER_ID,\"telegramChatId\":$USER_ID,\"text\":\"new problem\"}"
