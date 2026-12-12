import json
import time

import pytest

from assistant.agent import _derivable
from assistant.auth_token import TokenError, sign, verify
from assistant.schema import ANSWER_SCHEMA, Answer
from assistant.tools import TOOL_DEFINITIONS, numbers_in, period_range

SECRET = "s" * 40


def test_token_roundtrip_and_rejections():
    tok = sign({"clinic_id": "c1", "exp": time.time() + 60, "locale": "pt", "today": "2026-12-12"}, SECRET)
    ctx = verify(tok, SECRET)
    assert (ctx.clinic_id, ctx.currency, ctx.today) == ("c1", "BRL", "2026-12-12")
    with pytest.raises(TokenError):
        verify(tok, "t" * 40)  # wrong secret
    with pytest.raises(TokenError):
        verify(tok.replace(".", "x."), SECRET)  # tampered
    expired = sign({"clinic_id": "c1", "exp": time.time() - 1, "locale": "en", "today": "2026-12-12"}, SECRET)
    with pytest.raises(TokenError):
        verify(expired, SECRET)
    with pytest.raises(TokenError):
        verify(tok, "short")  # misconfigured server


def test_period_range_matches_ts_rules():
    assert period_range("month", "2028-02-10") == ("2028-02-01", "2028-02-29")
    assert period_range("year", "2026-07-01") == ("2026-01-01", "2026-12-31")
    assert period_range("day", "2026-07-01") == ("2026-07-01", "2026-07-01")


def test_strict_tool_schemas_are_closed():
    for tool in TOOL_DEFINITIONS:
        schema = tool["input_schema"]
        assert tool["strict"] is True
        assert schema["additionalProperties"] is False
        assert sorted(schema["required"]) == sorted(schema["properties"])
    assert ANSWER_SCHEMA["additionalProperties"] is False


def test_figure_verification():
    seen = numbers_in({"income_cents": 1000, "rows": [{"net": 250}], "ok": True})
    assert seen == {1000, 250}
    assert _derivable(1000, seen)
    assert _derivable(750, seen)  # difference of two returned values
    assert not _derivable(999, seen)


def test_answer_model_rejects_extra_fields():
    base = {
        "answer": "ok",
        "figures": [],
        "table": {"columns": [], "rows": []},
        "period_start": "",
        "period_end": "",
        "confidence": "high",
        "follow_ups": [],
    }
    Answer.model_validate(base)
    with pytest.raises(ValueError):
        Answer.model_validate({**base, "sql": "DROP TABLE"})
    json.dumps(ANSWER_SCHEMA)


def test_readonly_url_is_derived_from_main_url():
    from assistant.config import readonly_database_url

    base = {"DATABASE_URL": "postgres://owner:secret@ep-x-pooler.neon.tech/neondb?sslmode=require"}
    assert readonly_database_url(base) == ""
    env = {**base, "READONLY_ROLE": "clinicflow_ro", "READONLY_ROLE_PASSWORD": "p@ss/word:1"}
    assert (
        readonly_database_url(env)
        == "postgres://clinicflow_ro:p%40ss%2Fword%3A1@ep-x-pooler.neon.tech/neondb?sslmode=require"
    )
    assert readonly_database_url({**env, "DATABASE_URL_READONLY": "postgres://x"}) == "postgres://x"


def test_output_token_budget_stops_the_loop(monkeypatch):
    from contextlib import contextmanager
    from types import SimpleNamespace

    from assistant import agent
    from assistant.auth_token import Context
    from assistant.config import Settings

    @contextmanager
    def fake_connect(_url):
        yield None

    monkeypatch.setattr(agent, "connect", fake_connect)
    monkeypatch.setattr(agent, "run_tool", lambda *_: {"total_cents": 100})

    calls = []

    class FakeMessages:
        def create(self, **_kwargs):
            calls.append(1)
            block = SimpleNamespace(type="tool_use", id=f"t{len(calls)}", name="get_financial_summary", input={})
            return SimpleNamespace(
                stop_reason="tool_use",
                content=[block],
                usage=SimpleNamespace(input_tokens=100, output_tokens=10_000),
                model="test-model",
            )

    client = SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages()))
    settings = Settings(database_url="x", token_secret="s" * 32, model="test-model", max_tool_calls=50)
    ctx = Context(clinic_id="c", today="2026-12-10", locale="en", currency="USD")
    result = agent.Assistant(settings, client=client).ask("How much did we earn?", ctx)
    # 3 calls reach 30,000 output tokens, past the 24,000 budget: no fourth call starts.
    assert len(calls) == 3
    assert result.answer.confidence == "low"
    assert "narrower" in result.answer.answer
