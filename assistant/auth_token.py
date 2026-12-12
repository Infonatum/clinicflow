"""Short-lived HMAC token minted by the Next.js server for each question.

It carries the clinic id, the clinic's "today" and the locale. The model never sees or
chooses the clinic id: every tool reads it from the verified token.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import time
from dataclasses import dataclass

_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class TokenError(Exception):
    pass


@dataclass(frozen=True)
class Context:
    clinic_id: str
    today: str
    locale: str  # "en" | "pt"
    currency: str  # "USD" | "BRL"


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sign(payload: dict, secret: str) -> str:
    body = _b64(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode())
    mac = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    return f"{body}.{mac}"


def verify(token: str, secret: str, now: float | None = None) -> Context:
    if not secret or len(secret) < 32:
        raise TokenError("server misconfigured")
    try:
        body, mac = token.split(".", 1)
    except ValueError as exc:
        raise TokenError("malformed") from exc
    expected = _b64(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(mac, expected):
        raise TokenError("bad signature")
    try:
        data = json.loads(_unb64(body))
    except (ValueError, json.JSONDecodeError) as exc:
        raise TokenError("malformed") from exc
    if not isinstance(data, dict) or float(data.get("exp", 0)) < (now or time.time()):
        raise TokenError("expired")
    clinic_id, today, locale = data.get("clinic_id"), data.get("today"), data.get("locale")
    if not isinstance(clinic_id, str) or not clinic_id or not isinstance(today, str) or not _DATE.match(today):
        raise TokenError("bad claims")
    if locale not in ("en", "pt"):
        raise TokenError("bad claims")
    return Context(clinic_id=clinic_id, today=today, locale=locale, currency="BRL" if locale == "pt" else "USD")
