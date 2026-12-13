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
from .mock_report import MockReportAnthropic
from .reminders import ReminderAgent
from .report import ReportError, generate_report

log = logging.getLogger("clinicflow.assistant")

app = FastAPI(title="ClinicFlow assistant", docs_url=None, redoc_url=None, openapi_url=None)


class Question(BaseModel):
    question: str = Field(min_length=2, max_length=500)


class ReportRequest(BaseModel):
    month: str = Field(pattern=r"^\d{4}-\d{2}$")


@app.get("/api/py/health")
def health() -> dict:
    return {"ok": True}


def _authorize(token: str):
    settings = load_settings()
    try:
        ctx = verify(token, settings.token_secret)
    except TokenError as exc:
        raise HTTPException(status_code=401, detail="unauthorized") from exc
    if not settings.available:
        raise HTTPException(status_code=503, detail="unavailable")
    return settings, ctx


@app.post("/api/py/assistant")
def ask(body: Question, x_assistant_token: str = Header(default="")) -> dict:
    settings, ctx = _authorize(x_assistant_token)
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


@app.post("/api/py/report")
def report(body: ReportRequest, x_assistant_token: str = Header(default="")) -> dict:
    """Monthly report for the token's clinic. Read-only: the Next.js server stores what this returns."""
    settings, ctx = _authorize(x_assistant_token)
    try:
        client = MockReportAnthropic() if settings.mock else None
        result = generate_report(Assistant(settings, client=client), body.month, ctx)
    except ReportError as exc:
        raise HTTPException(status_code=400, detail="bad month") from exc
    except anthropic.RateLimitError as exc:
        raise HTTPException(status_code=503, detail="busy") from exc
    except (anthropic.APIStatusError, anthropic.APIConnectionError) as exc:
        log.warning("report upstream error: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="upstream") from exc
    return {
        "report": result.answer.model_dump(),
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
    settings, ctx = _authorize(x_assistant_token)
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
