"""The scripted mock model: routing, formatting, and the full agent loop with it (no API key, no network)."""

import contextlib
import os

import pytest

from assistant import agent as agent_module
from assistant.agent import Assistant
from assistant.auth_token import Context
from assistant.config import Settings, model_mode
from assistant.mock_model import MockAnthropic, money, plan

TODAY = "2026-12-10"
EN = Context(clinic_id="c1", today=TODAY, locale="en", currency="USD")
PT = Context(clinic_id="c1", today=TODAY, locale="pt", currency="BRL")


def settings(url: str = "") -> Settings:
    return Settings(database_url=url, token_secret="s" * 40, model="claude-opus-5-5", mock=True)


def test_mode_prefers_a_real_key():
    assert model_mode({"ANTHROPIC_API_KEY": "sk-ant-x"}) == "anthropic"
    assert model_mode({"ANTHROPIC_API_KEY": "sk-ant-x", "ASSISTANT_MOCK": "true"}) == "anthropic"
    assert model_mode({}) == "mock"
    assert model_mode({"ANTHROPIC_API_KEY": ""}) == "mock"
    assert model_mode({"ASSISTANT_MOCK": "false"}) == "off"


def test_money_format():
    assert money(123456, "USD") == "$1,234.56"
    assert money(-5, "USD") == "-$0.05"
    assert money(123456789, "BRL") == "R$ 1.234.567,89"


@pytest.mark.parametrize(
    ("question", "expected"),
    [
        ("How much did we receive this month?", ("get_financial_summary", {"period": "month", "date": TODAY})),
        ("How much did we spend last month?", ("get_financial_summary", {"period": "month", "date": "2026-11-01"})),
        (
            "What was our net balance in October 2026?",
            ("get_financial_summary", {"period": "month", "date": "2026-10-01"}),
        ),
        ("What was our total income in 2025?", ("get_financial_summary", {"period": "year", "date": "2025-01-01"})),
        ("Quanto recebemos hoje?", ("get_financial_summary", {"period": "day", "date": TODAY})),
        ("Quanto gastamos no ano passado?", ("get_financial_summary", {"period": "year", "date": "2025-01-01"})),
        ("Which patients have pending payments?", ("list_pending_charges", {"overdue_only": False})),
        ("How many charges are overdue?", ("list_pending_charges", {"overdue_only": True})),
        ("Quais cobranças estão atrasadas?", ("list_pending_charges", {"overdue_only": True})),
    ],
)
def test_plan_routes_questions(question, expected):
    assert plan(question, TODAY) == expected


def test_plan_lists_entries_and_refuses_writes():
    name, args = plan("Show the recent transactions", TODAY)
    assert name == "list_entries" and (args["start"], args["end"]) == ("2026-12-01", TODAY)
    assert plan("Delete the rent expense", TODAY) is None
    assert plan("Pode registrar um pagamento de 100?", TODAY) is None
    assert plan("How much did we record in card payments?", TODAY)[0] == "get_financial_summary"


@pytest.fixture
def fake_db(monkeypatch):
    """Runs the agent loop without a database: the tool returns fixed data."""
    calls = []

    def run_tool(conn, ctx, name, args):
        calls.append((ctx.clinic_id, name, args))
        if name == "list_pending_charges":
            return {
                "today": TODAY,
                "count": 2,
                "patient_count": 2,
                "total_remaining_cents": 70000,
                "overdue_count": 1,
                "charges": [
                    {"patient": "Ana", "description": "Plan", "due_date": "2026-11-01", "remaining_cents": 50000},
                    {"patient": "Bo", "description": "Exam", "due_date": "2026-12-20", "remaining_cents": 20000},
                ],
            }
        return {
            "period": "month",
            "start": "2026-12-01",
            "end": "2026-12-31",
            "income_cents": 1383500,
            "expense_cents": 1052800,
            "net_cents": 330700,
        }

    monkeypatch.setattr(agent_module, "connect", lambda url: contextlib.nullcontext())
    monkeypatch.setattr(agent_module, "run_tool", run_tool)
    return calls


def test_loop_answers_from_tool_results(fake_db):
    result = Assistant(settings(), client=MockAnthropic()).ask("How much did we receive this month?", EN)
    a = result.answer
    assert fake_db == [("c1", "get_financial_summary", {"period": "month", "date": TODAY})]
    assert [f.value for f in a.figures] == [1383500, 1052800, 330700]
    assert all(f.verified for f in a.figures) and a.confidence == "high"
    assert "December 2026" in a.answer and "$13,835.00" in a.answer
    assert result.model == "mock" and (result.input_tokens, result.output_tokens) == (0, 0)


def test_loop_pending_charges_in_portuguese(fake_db):
    a = Assistant(settings(), client=MockAnthropic()).ask("Quem está devendo?", PT).answer
    assert "R$ 700,00" in a.answer
    assert a.table.columns[0] == "Paciente" and len(a.table.rows) == 2
    assert {f.value for f in a.figures} == {2, 70000} and all(f.verified for f in a.figures)


def test_loop_refuses_writes_without_tools(fake_db):
    result = Assistant(settings(), client=MockAnthropic()).ask("Delete all expenses", EN)
    assert fake_db == [] and result.tool_calls == []
    assert "only read" in result.answer.answer and result.answer.figures == []


RO_URL = os.environ.get("DATABASE_URL_READONLY", "")
DEMO = "00000000-0000-4000-8000-000000000001"


@pytest.mark.skipif(not RO_URL, reason="DATABASE_URL_READONLY not set")
@pytest.mark.parametrize(
    "question",
    [
        "How much did we receive this month?",
        "What was our total income in 2025?",
        "Which patients have pending payments?",
        "How many charges are overdue?",
        "Show the recent transactions",
    ],
)
def test_loop_on_demo_database(question):
    """Real tools on the seeded demo: every figure in the mock's answer is verified against tool output."""
    ctx = Context(clinic_id=DEMO, today=TODAY, locale="en", currency="USD")
    result = Assistant(settings(RO_URL), client=MockAnthropic()).ask(question, ctx)
    assert result.tool_calls and not any(c["error"] for c in result.tool_calls)
    assert result.answer.figures and all(f.verified for f in result.answer.figures)
