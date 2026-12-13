"""Collection agent: grounding checks, the mock model, and the loop (with fake tools and on the seeded demo)."""

import contextlib
import json
import os
from types import SimpleNamespace

import pytest

from assistant import reminders as reminders_module
from assistant.auth_token import Context
from assistant.config import Settings
from assistant.mock_reminders import MockReminderModel
from assistant.reminders import (
    OUTPUT_SCHEMA,
    REMINDER_TOOLS,
    ReminderAgent,
    amounts_in,
    check_draft,
    overdue_by_patient,
)

TODAY = "2026-12-10"
EN = Context(clinic_id="c1", today=TODAY, locale="en", currency="USD")
PT = Context(clinic_id="c1", today=TODAY, locale="pt", currency="BRL")

PENDING = {
    "today": TODAY,
    "charges": [
        {
            "id": "ch1",
            "patient_id": "p1",
            "patient": "Ana Lima",
            "description": "Treatment plan",
            "due_date": "2026-11-01",
            "amount_cents": 50000,
            "paid_cents": 10000,
            "remaining_cents": 40000,
            "overdue": True,
        },
        {
            "id": "ch2",
            "patient_id": "p1",
            "patient": "Ana Lima",
            "description": "Exam",
            "due_date": "2026-12-01",
            "amount_cents": 12550,
            "paid_cents": 0,
            "remaining_cents": 12550,
            "overdue": True,
        },
        {
            "id": "ch3",
            "patient_id": "p2",
            "patient": "Bo Reyes",
            "description": "Session",
            "due_date": "2026-12-20",
            "amount_cents": 20000,
            "paid_cents": 0,
            "remaining_cents": 20000,
            "overdue": False,
        },
    ],
}


def settings(url: str = "") -> Settings:
    return Settings(database_url=url, token_secret="s" * 40, model="claude-opus-5-5", mock=True)


def test_reminder_tools_are_read_only_subset_and_schema_closed():
    assert [t["name"] for t in REMINDER_TOOLS] == ["list_pending_charges", "get_patient_balance"]
    assert OUTPUT_SCHEMA["additionalProperties"] is False
    assert OUTPUT_SCHEMA["properties"]["drafts"]["items"]["additionalProperties"] is False


def test_amounts_in_each_currency():
    assert amounts_in("You owe $1,234.56 and $50.", "USD") == [123456, 5000]
    assert amounts_in("Valor R$ 1.234,56 e R$ 80", "BRL") == [123456, 8000]
    assert amounts_in("Valor R$ 1.234,56", "USD") == []  # a BRL amount is not read as dollars


def test_overdue_grouping_skips_future_charges():
    grouped = overdue_by_patient(PENDING)
    assert list(grouped) == ["p1"]
    p = grouped["p1"]
    assert (p["overdue_cents"], len(p["charges"]), p["oldest_due_date"]) == (52550, 2, "2026-11-01")
    assert {52550, 40000, 12550, 50000, 10000} <= p["allowed"]


def test_check_draft_rejects_ungrounded_or_unsafe_messages():
    p = overdue_by_patient(PENDING)["p1"]
    assert check_draft("Hi Ana, you have $525.50 overdue since 11/01/2026. Thanks!", p, "USD") is None
    assert "amounts" in check_draft("Hi Ana, you have $600.00 overdue. Thanks, the team!", p, "USD")
    assert "state" in check_draft("Hi Ana, please remember your overdue balance. Thanks!", p, "USD")
    assert "links" in check_draft("Hi Ana, pay $525.50 at https://evil.example now please", p, "USD")
    assert "links" in check_draft("Hi Ana, pay $525.50 at pay-now.com today, thank you", p, "USD")
    assert "overdue patients" in check_draft("Hi Bo, you owe $200.00 for your session.", None, "USD")


@pytest.fixture
def fake_db(monkeypatch):
    calls = []

    def run_tool(conn, ctx, name, args):
        calls.append((ctx.clinic_id, name, args))
        return PENDING

    monkeypatch.setattr(reminders_module, "connect", lambda url: contextlib.nullcontext())
    monkeypatch.setattr(reminders_module, "run_tool", run_tool)
    return calls


def test_mock_drafts_one_grounded_reminder_per_overdue_patient(fake_db):
    result = ReminderAgent(settings(), client=MockReminderModel()).draft(EN, "Sunny Clinic")
    assert fake_db == [("c1", "list_pending_charges", {"overdue_only": True})]
    assert [d.patient_id for d in result.drafts] == ["p1"] and result.dropped == 0
    d = result.drafts[0]
    assert (d.patient_name, d.overdue_cents, d.charge_count, d.oldest_due_date) == ("Ana Lima", 52550, 2, "2026-11-01")
    assert "Hi Ana" in d.message and "$525.50" in d.message and "Sunny Clinic" in d.message
    assert result.model == "mock" and (result.input_tokens, result.output_tokens) == (0, 0)


def test_mock_drafts_in_portuguese(fake_db):
    result = ReminderAgent(settings(), client=MockReminderModel()).draft(PT, "Clínica Sol")
    d = result.drafts[0]
    assert "Olá, Ana" in d.message and "R$ 525,50" in d.message and "01/11/2026" in d.message
    assert "pacientes" in result.summary


class _ScriptedModel:
    """Returns the given final answers in order, after one list_pending_charges call."""

    def __init__(self, *answers: dict):
        self.answers = list(answers)
        self.calls = 0
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

    def create(self, **kwargs):
        self.calls += 1
        self.sent = kwargs
        usage = SimpleNamespace(input_tokens=10, output_tokens=10)
        if self.calls == 1:
            block = SimpleNamespace(type="tool_use", id="t1", name="list_pending_charges", input={"overdue_only": True})
            return SimpleNamespace(content=[block], stop_reason="tool_use", model="m", usage=usage)
        text = SimpleNamespace(type="text", text=json.dumps(self.answers.pop(0)))
        return SimpleNamespace(content=[text], stop_reason="end_turn", model="m", usage=usage)


def test_ungrounded_drafts_get_one_retry_then_are_dropped(fake_db):
    bad = {
        "summary": "s",
        "drafts": [
            {"patient_id": "p1", "message": "Hi Ana, you owe $999.00, please pay soon. Thanks!"},
            {"patient_id": "p2", "message": "Hi Bo, you owe $200.00 for the session. Thanks!"},
        ],
    }
    good = {"summary": "s", "drafts": [{"patient_id": "p1", "message": "Hi Ana, $525.50 is overdue. Thank you!"}]}
    model = _ScriptedModel(bad, good)
    result = ReminderAgent(settings(), client=model).draft(EN, "Sunny Clinic")
    assert model.calls == 3  # tool call, bad answer, fixed answer
    assert [d.overdue_cents for d in result.drafts] == [52550] and result.dropped == 0

    model = _ScriptedModel(bad, bad)
    result = ReminderAgent(settings(), client=model).draft(EN, "Sunny Clinic")
    assert result.drafts == [] and result.dropped == 2


def test_figures_never_come_from_the_model(fake_db):
    # The model cannot change the name or amounts shown to staff: they are copied from the tool result.
    answer = {"summary": "s", "drafts": [{"patient_id": "p1", "message": "Hi Ana, $400.00 is overdue. Thank you!"}]}
    result = ReminderAgent(settings(), client=_ScriptedModel(answer)).draft(EN, "Sunny Clinic")
    assert result.drafts[0].model_dump()["overdue_cents"] == 52550
    assert result.drafts[0].patient_name == "Ana Lima"


def test_reminder_prompt_caches_a_fixed_block_and_reports_cache_usage(fake_db):
    answer = {"summary": "s", "drafts": [{"patient_id": "p1", "message": "Hi Ana, $400.00 is overdue. Thank you!"}]}
    sent = []
    for ctx, clinic in ((EN, "Sunny Clinic"), (PT, "Clínica Sol")):
        model = _ScriptedModel(answer, answer)  # the USD amount fails in BRL: one retry
        ReminderAgent(settings(), client=model).draft(ctx, clinic)
        sent.append(model.sent)
    fixed = [s["system"][0] for s in sent]
    # Same fixed block for every clinic, language and day, with the cache breakpoint; the rest after it.
    assert fixed[0] == fixed[1] and fixed[0]["cache_control"] == {"type": "ephemeral"}
    for value in ("Sunny", "Sol", TODAY, "USD", "BRL", "Portuguese", "{"):
        assert value not in fixed[0]["text"]
    assert "Sunny Clinic" in sent[0]["system"][1]["text"] and "R$ 1.234,56 (BRL)" in sent[1]["system"][1]["text"]
    assert all(s["cache_control"] == {"type": "ephemeral"} for s in sent)

    result = ReminderAgent(settings(), client=_ScriptedModel(answer)).draft(EN, "Sunny Clinic")
    usage = result.usage()
    assert usage["input_tokens"] == 20 and usage["cache_read_input_tokens"] == 0
    assert "estimated_cost_micro_usd" not in usage  # model "m" has no price: unknown, not guessed


RO_URL = os.environ.get("DATABASE_URL_READONLY", "")
DEMO = "00000000-0000-4000-8000-000000000001"


@pytest.mark.skipif(not RO_URL, reason="DATABASE_URL_READONLY not set")
def test_mock_on_demo_database_matches_sql():
    from assistant.db import connect

    ctx = Context(clinic_id=DEMO, today=TODAY, locale="en", currency="USD")
    result = ReminderAgent(settings(RO_URL), client=MockReminderModel()).draft(ctx, "Infonatum Clinic")
    with connect(RO_URL) as conn:
        rows = conn.execute(
            """SELECT c.patient_id, sum(c.amount_cents - coalesce((SELECT sum(e.amount_cents) FROM cash_entries e
                      WHERE e.charge_id = c.id AND e.type = 'income'), 0))::int AS overdue
               FROM charges c WHERE c.clinic_id = %s AND c.status = 'open' AND c.due_date < %s
               GROUP BY c.patient_id""",
            (DEMO, TODAY),
        ).fetchall()
    expected = {r["patient_id"]: r["overdue"] for r in rows if r["overdue"] > 0}
    assert {d.patient_id: d.overdue_cents for d in result.drafts} == expected
    assert result.dropped == 0

    other = Context(clinic_id="someone-else", today=TODAY, locale="en", currency="USD")
    assert ReminderAgent(settings(RO_URL), client=MockReminderModel()).draft(other, "X").drafts == []


def test_endpoint_requires_a_signed_token(monkeypatch):
    from fastapi.testclient import TestClient

    from assistant.app import app

    monkeypatch.setenv("ASSISTANT_TOKEN_SECRET", "s" * 40)
    client = TestClient(app)
    res = client.post("/api/py/reminders", json={"clinic_name": "X"}, headers={"x-assistant-token": "bad.token"})
    assert res.status_code == 401
    res = client.post("/api/py/reminders", json={"clinic_name": ""}, headers={"x-assistant-token": "bad.token"})
    assert res.status_code == 422


@pytest.mark.skipif(not RO_URL, reason="DATABASE_URL_READONLY not set")
def test_endpoint_returns_mock_drafts_for_the_token_clinic(monkeypatch):
    import time

    from fastapi.testclient import TestClient

    from assistant.app import app
    from assistant.auth_token import sign

    monkeypatch.setenv("ASSISTANT_TOKEN_SECRET", "s" * 40)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.delenv("ASSISTANT_MOCK", raising=False)
    token = sign({"clinic_id": DEMO, "exp": time.time() + 60, "locale": "en", "today": TODAY}, "s" * 40)
    res = TestClient(app).post(
        "/api/py/reminders", json={"clinic_name": "Infonatum Clinic"}, headers={"x-assistant-token": token}
    )
    assert res.status_code == 200
    body = res.json()
    assert body["mock"] is True and body["drafts"] and body["dropped"] == 0
    assert all(d["overdue_cents"] > 0 for d in body["drafts"])
