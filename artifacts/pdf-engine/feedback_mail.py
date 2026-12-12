"""Send a Feedback page note through this engine's SMTP settings."""

from __future__ import annotations

import os
import smtplib
from email.message import EmailMessage


class FeedbackMailError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def _clip(value, limit: int) -> str:
    text = str("" if value is None else value).replace("\r\n", "\n").strip()
    return text if len(text) <= limit else text[:limit]


def _tag_line(tag: dict) -> str:
    kind = str(tag.get("kind") or "")
    if kind not in {"lead", "quote"}:
        return ""
    name = _clip(tag.get("name"), 160)
    company = _clip(tag.get("company"), 160)
    reference = _clip(tag.get("referenceNumber"), 80)
    tag_id = _clip(tag.get("id"), 80)
    bits = [name, company, reference] if kind == "lead" else [name, reference, tag_id]
    return " · ".join(bit for bit in bits if bit)


def build_feedback_email(note: dict) -> tuple[str, str]:
    about = _clip(note.get("about"), 20)
    if about not in {"bug", "change"}:
        raise FeedbackMailError("Say whether Nexus did not work, or a change should be made.")
    page = _clip(note.get("pageLabel"), 120)
    field = _clip(note.get("fieldLabel"), 240)
    exact = _clip(note.get("exactChange"), 500)
    if not page or not field or not exact:
        raise FeedbackMailError("Page, field, and exact change are required.")
    words = _clip(note.get("words"), 4000)
    step = _clip(note.get("stepLabel"), 80)
    about_label = (
        "Nexus did not work as expected" if about == "bug" else "A change should be made"
    )
    subject_kind = "did not work" if about == "bug" else "change"
    tags = note.get("tags") if isinstance(note.get("tags"), list) else []
    lead_lines = []
    quote_lines = []
    for tag in tags:
        if not isinstance(tag, dict):
            continue
        line = _tag_line(tag)
        if not line:
            continue
        if tag.get("kind") == "lead" and len(lead_lines) < 20:
            lead_lines.append(line)
        elif tag.get("kind") == "quote" and len(quote_lines) < 20:
            quote_lines.append(line)
    lines = [
        "A note was sent from the Feedback page.",
        "",
        f"About: {about_label}",
        f"Page: {page}",
    ]
    if step:
        lines.append(f"Step: {step}")
    lines.extend(["Field: " + field, "", "Exact change:", exact])
    if words:
        lines.extend(["", "In their own words:", words])
    if lead_lines:
        lines.extend(["", "Leads:", *[f"- {line}" for line in lead_lines]])
    if quote_lines:
        lines.extend(["", "Quotes:", *[f"- {line}" for line in quote_lines]])
    sent = _clip(note.get("sentAt"), 40) or ""
    if sent:
        lines.extend(["", f"Sent: {sent}"])
    subject = f"Nexus feedback — {subject_kind} — {page} — {field}"
    subject = " ".join(subject.split())
    if len(subject) > 180:
        subject = subject[:177] + "..."
    body = "\n".join(lines)
    if len(body) > 12000:
        body = body[:12000]
    return subject, body


def send_feedback(note: dict) -> None:
    subject, body = build_feedback_email(note)
    host = os.environ.get("SMTP_HOST", "").strip()
    user = os.environ.get("SMTP_USER", "").strip()
    password = os.environ.get("SMTP_PASS", "")
    if not host or not user or not password:
        raise FeedbackMailError("SMTP is not configured on the proposal engine.", 503)
    try:
        port = int(os.environ.get("SMTP_PORT") or "587")
    except ValueError as exc:
        raise FeedbackMailError("SMTP_PORT is not a number.", 503) from exc
    sender = (os.environ.get("SMTP_FROM") or user).strip()
    recipient = (os.environ.get("NOTIFY_EMAIL_TO") or "iank.njenga@gmail.com").strip()
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = recipient
    message.set_content(body)
    secure = os.environ.get("SMTP_SECURE") == "1" or port == 465
    try:
        if secure:
            with smtplib.SMTP_SSL(host, port, timeout=20) as smtp:
                smtp.login(user, password)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(host, port, timeout=20) as smtp:
                smtp.ehlo()
                smtp.starttls()
                smtp.ehlo()
                smtp.login(user, password)
                smtp.send_message(message)
    except FeedbackMailError:
        raise
    except Exception as exc:
        raise FeedbackMailError("Feedback could not be sent.", 502) from exc
