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
