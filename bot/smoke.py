"""Smoke test for the forwarding handler.

Runs the real on_text against a real API with stubbed Telegram objects, so the
branches that decide what the user is told get exercised without a bot token
or a human typing into Telegram. Driven by scripts/smoke-bot.sh.
"""

import asyncio
import os
import sys
import types

import httpx

import main

API_URL = os.environ.get("API_URL", "http://api:3000")
INTERNAL_API_KEY = os.environ.get("INTERNAL_API_KEY", "")
PROBE_USER_ID = 770001

failures: list[str] = []


class FakeUser:
    def __init__(self, uid: int) -> None:
        self.id = uid
        self.username = "probe"
        self.first_name = "Probe"


class FakeMessage:
    """Only the surface on_text actually touches."""

    def __init__(self, text: str) -> None:
        self.text = text
        self.chat_id = PROBE_USER_ID
        self.from_user = FakeUser(PROBE_USER_ID)
        self.replies: list[str] = []

    async def reply_text(self, text: str) -> None:
        self.replies.append(text)


def context_for(client: httpx.AsyncClient) -> types.SimpleNamespace:
    app = types.SimpleNamespace(bot_data={"http": client})
    return types.SimpleNamespace(application=app)


async def check(label: str, client: httpx.AsyncClient, text: str, expected: str | None) -> None:
    message = FakeMessage(text)
    update = types.SimpleNamespace(message=message)
    await main.on_text(update, context_for(client))

    got = message.replies[0] if message.replies else None
    if got == expected:
        print(f"ok   {label}")
        return

    failures.append(label)
    print(f"FAIL {label}\n       want: {expected!r}\n       got:  {got!r}")


async def run() -> None:
    good_headers = {"x-internal-key": INTERNAL_API_KEY}

    async with httpx.AsyncClient(
        base_url=API_URL, timeout=10.0, headers=good_headers
    ) as client:
        # Forwarded successfully: the user hears nothing, the operator sees it.
        await check("valid text is forwarded silently", client, "smoke probe", None)
        # Trimmed to empty, so the API would 400. Dropped before the call.
        await check("whitespace-only is dropped", client, "     ", None)

    async with httpx.AsyncClient(
        base_url=API_URL, timeout=10.0, headers={"x-internal-key": "wrong-key"}
    ) as client:
        # Our misconfiguration must not leak into the user's chat.
        await check("bad internal key is generic", client, "probe", main.TRY_AGAIN)

    async with httpx.AsyncClient(
        base_url="http://api:9999", timeout=2.0, headers=good_headers
    ) as client:
        await check("unreachable api is generic", client, "probe", main.TRY_AGAIN)


asyncio.run(run())

if failures:
    print(f"\n{len(failures)} check(s) failed")
    sys.exit(1)

print("\nall checks passed")
