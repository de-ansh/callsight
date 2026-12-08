"""Workspace invitations through Resend's HTTPS API or an SMTP fallback."""

from __future__ import annotations

import logging
import smtplib
import ssl
from email.message import EmailMessage

import httpx

from .config import Settings

log = logging.getLogger("callsight.mailer")


class EmailUnavailable(RuntimeError):
    pass


def enabled(settings: Settings) -> bool:
    return bool(settings.smtp_from and (settings.resend_api_key or settings.smtp_host))


def send(settings: Settings, recipient: str, subject: str, text: str) -> None:
    if not enabled(settings):
        raise EmailUnavailable("Email delivery is not configured")
    if settings.resend_api_key:
        try:
            response = httpx.post(
                "https://api.resend.com/emails",
                json={"from": settings.smtp_from, "to": [recipient], "subject": subject, "text": text},
                headers={"Authorization": f"Bearer {settings.resend_api_key}"},
                timeout=15,
            )
        except httpx.HTTPError as exc:
            log.error("Resend API request failed: %s", exc)
            raise EmailUnavailable("Email delivery failed") from exc
        if response.is_error:
            log.error("Resend rejected invitation email: HTTP %s %s", response.status_code, response.text[:300])
            raise EmailUnavailable("Email delivery failed")
        return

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
        log.error("SMTP invitation email failed: %s", exc)
        raise EmailUnavailable("Email delivery failed") from exc
