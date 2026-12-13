"""FastAPI service: POST /api/py/assistant (called only by the Next.js server)."""

from __future__ import annotations

import logging

import anthropic
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from .agent import Assistant
from .auth_token import TokenError, verify
from .config import load_settings
from .mock_model import MockAnthropic
from .mock_reminders import MockReminderModel
from .reminders import ReminderAgent

log = logging.getLogger("clinicflow.assistant")

app = FastAPI(title="ClinicFlow assistant", docs_url=None, redoc_url=None, openapi_url=None)


class Question(BaseModel):
    question: str = Field(min_length=2, max_length=500)


@app.get("/api/py/health")
def health() -> dict:
    return {"ok": True}


@app.post("/api/py/assistant")
def ask(body: Question, x_assistant_token: str = Header(default="")) -> dict:
    settings = load_settings()
    try:
        ctx = verify(x_assistant_token, settings.token_secret)
    except TokenError as exc:
        raise HTTPException(status_code=401, detail="unauthorized") from exc
    if not settings.available:
        raise HTTPException(status_code=503, detail="unavailable")
    try:
        client = MockAnthropic() if settings.mock else None
        result = Assistant(settings, client=client).ask(body.question.strip(), ctx)
    except anthropic.RateLimitError as exc:
        raise HTTPException(status_code=503, detail="busy") from exc
    except (anthropic.APIStatusError, anthropic.APIConnectionError) as exc:
        log.warning("assistant upstream error: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="upstream") from exc
    return {
        "answer": result.answer.model_dump(),
        "tool_calls": result.tool_calls,
        "usage": {"input_tokens": result.input_tokens, "output_tokens": result.output_tokens},
        "latency_ms": result.latency_ms,
        "model": result.model,
        "mock": settings.mock,
    }


class ReminderRequest(BaseModel):
    clinic_name: str = Field(min_length=1, max_length=120)


@app.post("/api/py/reminders")
def draft_reminders(body: ReminderRequest, x_assistant_token: str = Header(default="")) -> dict:
    """Collection agent: drafts payment reminders for overdue patients. It only drafts; the app stores them
    for a person to edit, approve or dismiss."""
    settings = load_settings()
    try:
        ctx = verify(x_assistant_token, settings.token_secret)
    except TokenError as exc:
        raise HTTPException(status_code=401, detail="unauthorized") from exc
    if not settings.available:
        raise HTTPException(status_code=503, detail="unavailable")
    try:
        client = MockReminderModel() if settings.mock else None
        result = ReminderAgent(settings, client=client).draft(ctx, body.clinic_name.strip())
    except anthropic.RateLimitError as exc:
        raise HTTPException(status_code=503, detail="busy") from exc
    except (anthropic.APIStatusError, anthropic.APIConnectionError) as exc:
        log.warning("reminders upstream error: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="upstream") from exc
    return {
        "summary": result.summary,
        "drafts": [d.model_dump() for d in result.drafts],
        "dropped": result.dropped,
        "tool_calls": result.tool_calls,
        "usage": {"input_tokens": result.input_tokens, "output_tokens": result.output_tokens},
        "latency_ms": result.latency_ms,
        "model": result.model,
        "mock": settings.mock,
    }
