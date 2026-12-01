import asyncio
import logging
from email.message import EmailMessage

import aiosmtplib

from app.core.config import settings

log = logging.getLogger("projolink.email")


async def send_email(to: list[str], subject: str, body: str) -> None:
    if not to:
        return
    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM
    msg["To"] = ", ".join(to)
    msg["Subject"] = subject
    msg.set_content(body)
    await aiosmtplib.send(
        msg,
        hostname=settings.SMTP_HOST,
        port=settings.SMTP_PORT,
        username=settings.SMTP_USER,
        password=settings.SMTP_PASSWORD,
        start_tls=settings.SMTP_STARTTLS,
        use_tls=settings.SMTP_SSL,
        timeout=10,
    )


def send_email_background(to: list[str], subject: str, body: str) -> None:
    """Fire-and-forget: an SMTP outage must never break alerting or a request."""

    async def _run():
        try:
            await send_email(to, subject, body)
        except Exception as exc:  # noqa: BLE001
            log.warning("E-mail to %s failed: %s", to, exc)

    asyncio.get_running_loop().create_task(_run())
