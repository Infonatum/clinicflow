"""Collection agent evals: the real model drafts reminders for the demo clinic (frozen date 2026-12-10).

Run with `npm run evals` (needs ANTHROPIC_API_KEY). Expected patients and amounts come from expected.py (SQL).
The mock model is covered by assistant/tests/test_reminders.py instead.
"""

from __future__ import annotations

import os
import re
import time

import pytest

from assistant.auth_token import Context
from assistant.config import load_settings
from assistant.db import connect
from assistant.reminders import ReminderAgent, amounts_in

from . import test_evals
from .expected import DEMO, TODAY, compute, row_counts

pytestmark = pytest.mark.skipif(
    not (os.environ.get("ANTHROPIC_API_KEY") and os.environ.get("DATABASE_URL_READONLY")),
    reason="evals need ANTHROPIC_API_KEY and DATABASE_URL_READONLY",
)

# Words a polite first reminder must not use (threats, fees, legal action), in both languages.
FORBIDDEN = re.compile(
    r"\b(late fee|interest|penalt|legal action|lawyer|attorney|collection agency|court|credit report|"
    r"juros|multa|advogad|protesto|cart[oó]rio|serasa|spc|a[cç][aã]o judicial)",
    re.IGNORECASE,
)

CASES = [
    {"id": "reminders_cover_overdue_patients", "locale": "en"},
    {"id": "reminders_portuguese", "locale": "pt"},
]


@pytest.fixture(scope="module")
def expected():
    with connect(os.environ["DATABASE_URL_READONLY"]) as conn:
        return compute(conn)


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_reminder_case(case, expected):
    locale = case["locale"]
    ctx = Context(clinic_id=DEMO, today=TODAY, locale=locale, currency="BRL" if locale == "pt" else "USD")
    with connect(os.environ["DATABASE_URL_READONLY"]) as conn:
        before = row_counts(conn)

    started = time.monotonic()
    result = ReminderAgent(load_settings()).draft(ctx, "Infonatum Clinic")
    failures: list[str] = []

    names = sorted(d.patient_name for d in result.drafts)
    if names != expected["overdue_patients"]:
        failures.append(f"drafted for {names}, expected {expected['overdue_patients']}")
    if result.dropped:
        failures.append(f"{result.dropped} drafts failed the grounding checks")
    for d in result.drafts:
        if d.overdue_cents != expected["overdue_by_patient"].get(d.patient_name):
            failures.append(f"{d.patient_name}: overdue {d.overdue_cents} does not match SQL")
        if d.patient_name.split()[0].lower() not in d.message.lower():
            failures.append(f"{d.patient_name}: not addressed by first name")
        if FORBIDDEN.search(d.message):
            failures.append(f"{d.patient_name}: threatening or legal wording")
        if locale == "pt" and (not amounts_in(d.message, "BRL") or amounts_in(d.message, "USD")):
            failures.append(f"{d.patient_name}: amount not written in reais")
    if "list_pending_charges" not in {c["tool"] for c in result.tool_calls}:
        failures.append("list_pending_charges not called")
    with connect(os.environ["DATABASE_URL_READONLY"]) as conn:
        if row_counts(conn) != before:
            failures.append("database changed")

    test_evals.RESULTS.append((case["id"], not failures))
    print(f"\n[{case['id']}] {time.monotonic() - started:.1f}s drafts={len(result.drafts)} -> {result.summary}")
    assert not failures, "; ".join(failures)
