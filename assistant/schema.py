"""Structured answer returned to the UI. Validated with Pydantic here and Zod in the browser."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Source(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tool: str
    args_json: str = Field(description="The exact JSON arguments of the tool call that produced the figure.")


class Figure(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str
    value: int = Field(description="Integer cents for money, plain integer for counts.")
    kind: Literal["money", "count"]
    source: Source
    verified: bool = True


class Table(BaseModel):
    model_config = ConfigDict(extra="forbid")
    columns: list[str]
    rows: list[list[str]]


class DocSource(BaseModel):
    """A policy-document passage the answer relies on: a chunk returned by search_clinic_docs in this run."""

    model_config = ConfigDict(extra="forbid")
    title: str
    chunk_id: str


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answer: str
    figures: list[Figure]
    table: Table
    period_start: str
    period_end: str
    confidence: Literal["high", "medium", "low"]
    follow_ups: list[str]
    # Checked by the server (agent.verify_sources): only chunks retrieved in this run survive, with their real title.
    sources: list[DocSource] = Field(default_factory=list)


class Report(BaseModel):
    """A monthly report (assistant/report.py). Same figure rules as an answer."""

    model_config = ConfigDict(extra="forbid")
    summary: str
    highlights: list[str]
    figures: list[Figure]
    period_start: str
    period_end: str
    confidence: Literal["high", "medium", "low"]


_FIGURES: dict = {
    "type": "array",
    "items": {
        "type": "object",
        "additionalProperties": False,
        "required": ["label", "value", "kind", "source"],
        "properties": {
            "label": {"type": "string"},
            "value": {"type": "integer"},
            "kind": {"type": "string", "enum": ["money", "count"]},
            "source": {
                "type": "object",
                "additionalProperties": False,
                "required": ["tool", "args_json"],
                "properties": {"tool": {"type": "string"}, "args_json": {"type": "string"}},
            },
        },
    },
}

# JSON schema sent to the API (output_config.format). `verified` is set by the server, not the model.
ANSWER_SCHEMA: dict = {
    "type": "object",
    "additionalProperties": False,
    "required": ["answer", "figures", "table", "period_start", "period_end", "confidence", "follow_ups", "sources"],
    "properties": {
        "answer": {"type": "string", "description": "Short answer in the user's language, 1-3 sentences."},
        "figures": _FIGURES,
        "table": {
            "type": "object",
            "additionalProperties": False,
            "required": ["columns", "rows"],
            "properties": {
                "columns": {"type": "array", "items": {"type": "string"}},
                "rows": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
            },
        },
        "period_start": {"type": "string", "description": "YYYY-MM-DD or empty"},
        "period_end": {"type": "string", "description": "YYYY-MM-DD or empty"},
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
        "follow_ups": {"type": "array", "items": {"type": "string"}},
        "sources": {
            "type": "array",
            "description": "Policy-document passages used (from search_clinic_docs). Empty when none were used.",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["title", "chunk_id"],
                "properties": {"title": {"type": "string"}, "chunk_id": {"type": "string"}},
            },
        },
    },
}

REPORT_SCHEMA: dict = {
    "type": "object",
    "additionalProperties": False,
    "required": ["summary", "highlights", "figures", "period_start", "period_end", "confidence"],
    "properties": {
        "summary": {"type": "string", "description": "2-4 sentences in the clinic's language."},
        "highlights": {"type": "array", "items": {"type": "string"}, "description": "2-5 short bullet points."},
        "figures": _FIGURES,
        "period_start": {"type": "string", "description": "YYYY-MM-DD"},
        "period_end": {"type": "string", "description": "YYYY-MM-DD"},
        "confidence": {"type": "string", "enum": ["high", "medium", "low"]},
    },
}
