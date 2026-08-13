"""Telegram support bot.

Forwards user text to the API and does nothing else. Operator replies travel
the other way without touching this process: the API holds the bot token and
calls Telegram itself, so there is no inbound channel here to secure.
"""

import logging
import os
import time

import httpx
from telegram import Update
from telegram.ext import (
    Application,
    CommandHandler,
    ContextTypes,
    MessageHandler,
    filters,
)

logging.basicConfig(
    format="%(asctime)s %(levelname)s %(name)s - %(message)s",
    level=logging.INFO,
)
logging.getLogger("httpx").setLevel(logging.WARNING)

log = logging.getLogger("bot")

API_URL = os.environ.get("API_URL", "http://api:3000").rstrip("/")
INTERNAL_API_KEY = os.environ.get("INTERNAL_API_KEY", "")
REQUEST_TIMEOUT = 10.0

GREETING = (
    "Hi! Describe your problem in a message and a support operator will reply "
    "here shortly."
)
TEXT_ONLY = "For now I can only accept text messages — please describe the problem in words."
TRY_AGAIN = "Could not pass your message on. Please try sending it again in a moment."
REJECTED = "That message could not be accepted. Please try rephrasing it."


async def on_startup(app: Application) -> None:
    """One client for the whole process — a fresh one per update would pay for
    the connection every time."""
    app.bot_data["http"] = httpx.AsyncClient(
        base_url=API_URL,
        timeout=REQUEST_TIMEOUT,
        headers={"x-internal-key": INTERNAL_API_KEY},
    )
    log.info("forwarding to %s", API_URL)


async def on_shutdown(app: Application) -> None:
    client = app.bot_data.get("http")
    if client is not None:
        await client.aclose()


async def start(update: Update, _context: ContextTypes.DEFAULT_TYPE) -> None:
    """Greeting only. The chat row is created by the first real message, so
    /start deliberately talks to nobody."""
    if update.message is None:
        return
    await update.message.reply_text(GREETING)


async def on_text(update: Update, context: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.message
    if message is None or message.from_user is None:
        return

    text = (message.text or "").strip()
    if not text:
        # The API trims and rejects empty text with a 400. Nothing to ask it.
        return

    user = message.from_user
    payload: dict[str, object] = {
        "telegramUserId": user.id,
        "telegramChatId": message.chat_id,
        "text": text,
    }
    if user.username:
        payload["username"] = user.username
    if user.first_name:
        payload["firstName"] = user.first_name

    client: httpx.AsyncClient = context.application.bot_data["http"]

    try:
        response = await client.post("/webhook/user-message", json=payload)
    except httpx.HTTPError as error:
        log.warning("api unreachable: %s", error)
        await message.reply_text(TRY_AGAIN)
        return

    if response.is_success:
        return

    if response.status_code == 400:
        log.warning("api rejected a message: %s", response.text)
        await message.reply_text(REJECTED)
        return

    if response.status_code in (401, 403):
        # Ours to fix, not the user's: the shared key is wrong or missing. The
        # reason stays in the log, the user just hears that it failed.
        log.error("api refused the internal key (%s)", response.status_code)
        await message.reply_text(TRY_AGAIN)
        return

    log.error("api failed with %s: %s", response.status_code, response.text)
    await message.reply_text(TRY_AGAIN)


async def on_unsupported(update: Update, _context: ContextTypes.DEFAULT_TYPE) -> None:
    """Photos, stickers, files. Message stores text only, so accepting these
    would mean promising history we cannot show the operator."""
    if update.message is None:
        return
    await update.message.reply_text(TEXT_ONLY)


def idle_without_token() -> None:
    """Stay alive so `docker-compose up` works on a fresh clone.

    Exiting here would make compose report a crashed service to anyone who
    has not filled in .env yet.
    """
    log.warning("BOT_TOKEN is empty — idling. Fill it in .env and restart.")
    while True:
        time.sleep(3600)


def main() -> None:
    token = os.environ.get("BOT_TOKEN", "").strip()
    if not token:
        idle_without_token()
        return

    if not INTERNAL_API_KEY:
        log.warning("INTERNAL_API_KEY is empty — the API will refuse every forward")

    log.info("starting bot, api at %s", API_URL)
    app = (
        Application.builder()
        .token(token)
        .post_init(on_startup)
        .post_shutdown(on_shutdown)
        .build()
    )

    app.add_handler(CommandHandler("start", start))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, on_text))
    app.add_handler(
        MessageHandler(
            ~filters.TEXT & ~filters.COMMAND & ~filters.StatusUpdate.ALL,
            on_unsupported,
        )
    )

    app.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
