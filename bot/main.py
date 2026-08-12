"""Telegram support bot.

Scaffold only: answers /start so the service can be smoke-tested. Forwarding
user messages to the API lands in the bot ticket.
"""

import logging
import os
import time

from telegram import Update
from telegram.ext import Application, CommandHandler, ContextTypes

logging.basicConfig(
    format="%(asctime)s %(levelname)s %(name)s - %(message)s",
    level=logging.INFO,
)
logging.getLogger("httpx").setLevel(logging.WARNING)

log = logging.getLogger("bot")

API_URL = os.environ.get("API_URL", "http://api:3000")


async def start(update: Update, _context: ContextTypes.DEFAULT_TYPE) -> None:
    await update.message.reply_text(
        "Support bot is up. Message forwarding is not wired yet."
    )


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

    log.info("starting bot, api at %s", API_URL)
    app = Application.builder().token(token).build()
    app.add_handler(CommandHandler("start", start))
    app.run_polling(allowed_updates=Update.ALL_TYPES)


if __name__ == "__main__":
    main()
