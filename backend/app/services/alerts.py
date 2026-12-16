"""Email and Telegram alerts. Each one is off until its settings are in .env."""
import logging
import os
import smtplib
from email.message import EmailMessage

import httpx

log = logging.getLogger("greenfield.alerts")


def send_alert(subject: str, body: str) -> None:
    for send in (send_email, send_telegram):
        try:
            send(subject, body)
        except Exception as error:  # an alert failing must not lose the sensor reading
            log.warning("%s failed: %s", send.__name__, type(error).__name__)


def send_email(subject: str, body: str) -> None:
    host, to = os.getenv("SMTP_HOST"), os.getenv("ALERT_EMAIL_TO")
    user, password = os.getenv("SMTP_USERNAME"), os.getenv("SMTP_PASSWORD")
    if not (host and to and user and password):
        return
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = user, to, subject
    message.set_content(body)
    with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=15) as server:
        server.starttls()
        server.login(user, password)
        server.send_message(message)


def send_telegram(subject: str, body: str) -> None:
    token, chat = os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
    if not (token and chat):
        return
    httpx.post(
        f"https://api.telegram.org/bot{token}/sendMessage",
        json={"chat_id": chat, "text": f"{subject}\n\n{body}"},
        timeout=15,
    ).raise_for_status()
