"""Small SMTP sender for account invitations and sign-in links."""

from __future__ import annotations

import smtplib
import ssl
from email.message import EmailMessage

from .config import Settings


class EmailUnavailable(RuntimeError):
    pass


def enabled(settings: Settings) -> bool:
    return bool(settings.smtp_host and settings.smtp_from)


def send(settings: Settings, recipient: str, subject: str, text: str) -> None:
    if not enabled(settings):
        raise EmailUnavailable("Email delivery is not configured")
    message = EmailMessage()
    message["From"] = settings.smtp_from
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(text)
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as client:
            client.ehlo()
            if settings.smtp_starttls:
                client.starttls(context=ssl.create_default_context())
                client.ehlo()
            if settings.smtp_username:
                client.login(settings.smtp_username, settings.smtp_password)
            client.send_message(message)
    except (OSError, smtplib.SMTPException) as exc:
        raise EmailUnavailable("Email delivery failed") from exc
