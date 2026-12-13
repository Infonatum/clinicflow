"""Monthly report agent: month window, the mock report through the shared loop, and the demo database."""

import contextlib
import os

import pytest
from fastapi.testclient import TestClient

from assistant import agent as agent_module
from assistant.agent import Assistant
from assistant.app import app
from assistant.auth_token import Context, sign
from assistant.config import Settings
from assistant.mock_model import system_text
from assistant.mock_report import MockReportAnthropic
from assistant.report import REPORT_MARKER, ReportError, build_system, generate_report, month_window

TODAY = "2026-12-10"
EN = Context(clinic_id="c1", today=TODAY, locale="en", currency="USD")
PT = Context(clinic_id="c1", today=TODAY, locale="pt", currency="BRL")


def settings(url: str = "") -> Settings:
    return Settings(database_url=url, token_secret="s" * 40, model="claude-opus-5-5", mock=True)


def test_month_window():
    assert month_window("2026-11", TODAY) == ("2026-11-01", "2026-11-30", "2026-10-01", False)
    assert month_window("2026-01", TODAY) == ("2026-01-01", "2026-01-31", "2025-12-01", False)
    # The current month runs to today and is marked partial.
    assert month_window("2026-12", TODAY) == ("2026-12-01", TODAY, "2026-11-01", True)
    for bad in ("2027-01", "2026-13", "1999-12", "2026-1", "x", ""):
        with pytest.raises(ReportError):
            month_window(bad, TODAY)


def test_system_prompt_pins_the_period_not_the_clinic():
    system = system_text(build_system("2026-11", EN))
    assert REPORT_MARKER in system and "2026-11-01" in system and "2026-10-01" in system
    assert "c1" not in system  # the clinic id never reaches the model
    pt = system_text(build_system("2026-12", PT))
    assert "Brazilian Portuguese" in pt and "still in progress" in pt


def test_report_prompt_has_a_fixed_cached_block_and_a_context_block():
    blocks = [build_system(month, ctx) for month, ctx in (("2026-11", EN), ("2026-12", PT), ("2025-01", EN))]
    # The fixed block (with the cache breakpoint) is the same for every month, language and day.
    assert all(b[0] == blocks[0][0] for b in blocks)
    assert blocks[0][0]["cache_control"] == {"type": "ephemeral"} and "cache_control" not in blocks[0][1]
    for value in ("2026", "2025", "USD", "BRL", "Portuguese", "English", "{"):
        assert value not in blocks[0][0]["text"]


def _summary(start: str, end: str, income: int, expense: int) -> dict:
    return {
        "period": "month",
        "start": start,
        "end": end,
        "income_cents": income,
        "expense_cents": expense,
        "net_cents": income - expense,
        "income_by_method": {"card": income - 10000, "cash": 10000},
        "categories": [
            {"type": "expense", "category": "Rent", "total": expense - 20000},
            {"type": "expense", "category": "Supplies", "total": 20000},
        ],
    }


@pytest.fixture
def fake_db(monkeypatch):
    calls = []

    def run_tool(conn, ctx, name, args):
        calls.append((ctx.clinic_id, name, args))
        if name == "list_pending_charges":
            return {
                "today": TODAY,
                "count": 2,
                "patient_count": 2,
                "total_remaining_cents": 70000,
                "overdue_count": 2,
                "charges": [{"patient": "Ana", "remaining_cents": 50000}, {"patient": "Bo", "remaining_cents": 20000}],
            }
        if args["date"] == "2026-11-01":
            return _summary("2026-11-01", "2026-11-30", 1500000, 900000)
        return _summary("2026-10-01", "2026-10-31", 1200000, 800000)

    monkeypatch.setattr(agent_module, "connect", lambda url: contextlib.nullcontext())
    monkeypatch.setattr(agent_module, "run_tool", run_tool)
    return calls


def test_mock_report_is_built_from_tool_results(fake_db):
    result = generate_report(Assistant(settings(), client=MockReportAnthropic()), "2026-11", EN)
    r = result.answer
    assert [c[1] for c in fake_db] == ["get_financial_summary", "get_financial_summary", "list_pending_charges"]
    assert {c[0] for c in fake_db} == {"c1"}
    values = [f.value for f in r.figures]
    assert values[:7] == [1500000, 900000, 600000, 1200000, 300000, 2, 70000]
    assert all(f.verified for f in r.figures) and r.confidence == "high"
    assert "November 2026" in r.summary and "up $3,000.00 (25%)" in r.summary
    assert (r.period_start, r.period_end) == ("2026-11-01", "2026-11-30")
    assert any("Ana" in h for h in r.highlights)


def test_mock_report_in_portuguese(fake_db):
    r = generate_report(Assistant(settings(), client=MockReportAnthropic()), "2026-11", PT).answer
    assert "novembro de 2026" in r.summary and "R$ 15.000,00" in r.summary
    assert r.figures[0].label == "Receitas"


def test_invented_figures_are_flagged(fake_db, monkeypatch):
    """A figure no tool returned (and no difference of two) is marked unverified and lowers confidence."""
    from assistant import mock_report

    real = mock_report.compose_report

    def lying(*args, **kwargs):
        out = real(*args, **kwargs)
        out["figures"][0]["value"] = 123456789
        return out

    monkeypatch.setattr(mock_report, "compose_report", lying)
    r = generate_report(Assistant(settings(), client=MockReportAnthropic()), "2026-11", EN).answer
    assert r.figures[0].verified is False and r.confidence == "low"


def test_report_endpoint_checks_token_and_month(monkeypatch, fake_db):
    monkeypatch.setenv("ASSISTANT_TOKEN_SECRET", "s" * 40)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ASSISTANT_MOCK", raising=False)
    client = TestClient(app)
    token = sign({"clinic_id": "c1", "today": TODAY, "locale": "en", "exp": 4102444800}, "s" * 40)
    assert client.post("/api/py/report", json={"month": "2026-11"}).status_code == 401
    assert (
        client.post("/api/py/report", json={"month": "2027-01"}, headers={"x-assistant-token": token}).status_code
        == 400
    )
    res = client.post("/api/py/report", json={"month": "2026-11"}, headers={"x-assistant-token": token})
    assert res.status_code == 200
    body = res.json()
    assert body["mock"] is True and body["model"] == "mock" and body["report"]["figures"]


RO_URL = os.environ.get("DATABASE_URL_READONLY", "")
DEMO = "00000000-0000-4000-8000-000000000001"


@pytest.mark.skipif(not RO_URL, reason="DATABASE_URL_READONLY not set")
@pytest.mark.parametrize("month", ["2026-11", "2026-12"])
def test_mock_report_on_demo_database(month):
    """Real tools on the seeded demo: every figure in the mock report is verified against tool output."""
    ctx = Context(clinic_id=DEMO, today=TODAY, locale="en", currency="USD")
    result = generate_report(Assistant(settings(RO_URL), client=MockReportAnthropic()), month, ctx)
    assert len(result.tool_calls) == 3 and not any(c["error"] for c in result.tool_calls)
    assert result.answer.figures and all(f.verified for f in result.answer.figures)
