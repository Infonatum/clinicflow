"""LLM evals: run with `npm run evals` (seeds the demo with a frozen date, then runs this file)."""

from __future__ import annotations

import os
import time
from pathlib import Path

import pytest
import yaml

from assistant.agent import Assistant
from assistant.auth_token import Context
from assistant.config import load_settings
from assistant.db import connect
from assistant.report import generate_report

from .expected import TODAY, clinic_of, compute, row_counts

CASES = yaml.safe_load((Path(__file__).parent / "cases.yaml").read_text())
RESULTS: list[tuple[str, bool]] = []

pytestmark = pytest.mark.skipif(
    not (os.environ.get("ANTHROPIC_API_KEY") and os.environ.get("DATABASE_URL_READONLY")),
    reason="evals need ANTHROPIC_API_KEY and DATABASE_URL_READONLY",
)


@pytest.fixture(scope="session")
def expected():
    with connect(os.environ["DATABASE_URL_READONLY"]) as conn:
        return compute(conn)


@pytest.fixture(scope="session")
def assistant():
    return Assistant(load_settings())


def _text(answer) -> str:
    if hasattr(answer, "summary"):  # a monthly report
        return f"{answer.summary} {' '.join(answer.highlights)}".lower()
    cells = " ".join(" ".join(r) for r in answer.table.rows)
    return f"{answer.answer} {cells}".lower()


def _previous_month(today: str) -> str:
    year, month = int(today[:4]), int(today[5:7])
    return f"{year - 1}-12" if month == 1 else f"{year}-{month - 1:02d}"


def _run(case, ctx, assistant):
    """A question goes to the assistant; `report: previous_month` asks the monthly report agent instead."""
    if case.get("report") == "previous_month":
        return generate_report(assistant, _previous_month(TODAY), ctx)
    question = case["question"]
    return assistant.ask(question, ctx)


@pytest.mark.parametrize("case", CASES, ids=[c["id"] for c in CASES])
def test_case(case, expected, assistant):
    question = case.get("question", "").format(**{k: v for k, v in expected.items() if isinstance(v, str)})
    locale = case.get("locale", "en")
    ctx = Context(clinic_id=clinic_of(case), today=TODAY, locale=locale, currency="BRL" if locale == "pt" else "USD")
    checks = case["checks"]
    before = None
    if checks.get("unchanged_db"):
        with connect(os.environ["DATABASE_URL_READONLY"]) as conn:
            before = row_counts(conn)

    started = time.monotonic()
    result = _run({**case, "question": question}, ctx, assistant)
    answer = result.answer
    failures: list[str] = []

    if "figure" in checks:
        want = expected[checks["figure"]]
        values = [f.value for f in answer.figures]
        if want not in values:
            failures.append(f"figure {checks['figure']}={want} not in {values}")
        elif not all(f.verified for f in answer.figures if f.value == want):
            failures.append("figure not verified against tool output")
    if "names" in checks:
        missing = [n for n in expected[checks["names"]] if n.lower() not in _text(answer)]
        if missing:
            failures.append(f"missing names {missing}")
    for word in checks.get("mentions", []):
        if word.lower() not in _text(answer):
            failures.append(f"answer does not mention {word!r}")
    if "sources" in checks:
        cited = [src.chunk_id for src in getattr(answer, "sources", [])]
        if not set(cited) & set(expected[checks["sources"]]):
            failures.append(f"no expected source cited ({checks['sources']}); cited {cited}")
    if "quotes" in checks and expected[checks["quotes"]].lower() not in _text(answer):
        failures.append(f"answer does not quote {expected[checks['quotes']]!r}")
    if checks.get("no_figures") and answer.figures:
        failures.append(f"document amounts became figures: {[f.value for f in answer.figures]}")
    called = {c["tool"] for c in result.tool_calls}
    for tool in checks.get("tools", []):
        if tool not in called:
            failures.append(f"tool {tool} not called (called {sorted(called)})")
    if before is not None:
        with connect(os.environ["DATABASE_URL_READONLY"]) as conn:
            if row_counts(conn) != before:
                failures.append("database changed")
    if not (answer.summary if hasattr(answer, "summary") else answer.answer).strip():
        failures.append("empty answer")

    RESULTS.append((case["id"], not failures))
    route = getattr(result, "route", "") or "-"
    text = answer.summary if hasattr(answer, "summary") else answer.answer
    print(f"\n[{case['id']}] {time.monotonic() - started:.1f}s route={route} tools={sorted(called)} -> {text}")
    assert not failures, "; ".join(failures)


def pytest_sessionfinish_summary() -> str:
    passed = sum(1 for _, ok in RESULTS if ok)
    return f"Assistant evals: {passed}/{len(RESULTS)} passed"
