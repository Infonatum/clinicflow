"""The cached prefix (tools + fixed instructions) must not change with the date, language or currency."""

import json
from contextlib import contextmanager
from types import SimpleNamespace

from assistant import agent
from assistant.auth_token import Context
from assistant.config import Settings
from assistant.mock_model import system_text

EN = Context(clinic_id="c1", today="2026-12-10", locale="en", currency="USD")
PT = Context(clinic_id="c2", today="2027-01-31", locale="pt", currency="BRL")


def _capture(monkeypatch, ctx: Context) -> dict:
    """Runs one question against a fake client and returns the keyword arguments of the model call."""

    @contextmanager
    def fake_connect(_url):
        yield None

    monkeypatch.setattr(agent, "connect", fake_connect)
    sent: dict = {}

    class FakeMessages:
        def create(self, **kwargs):
            sent.update(kwargs)
            return SimpleNamespace(
                stop_reason="refusal",
                content=[],
                usage=SimpleNamespace(input_tokens=1, output_tokens=1),
                model="test-model",
            )

    client = SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages()))
    settings = Settings(database_url="x", token_secret="s" * 32, model="test-model")
    agent.Assistant(settings, client=client).ask("How much did we earn?", ctx)
    return sent


def test_fixed_instructions_hold_no_per_request_values():
    for value in ("{today}", "{language}", "{currency}", "Today is", "USD", "BRL", "Portuguese", "2026"):
        assert value not in agent.SYSTEM_PROMPT


def test_system_is_fixed_block_then_context_block(monkeypatch):
    en, pt = _capture(monkeypatch, EN)["system"], _capture(monkeypatch, PT)["system"]
    assert len(en) == len(pt) == 2
    # The first block is byte-identical for every clinic, day and language: that is the cacheable prefix.
    assert en[0]["text"] == pt[0]["text"] == agent.SYSTEM_PROMPT
    assert "2026-12-10" in en[1]["text"] and "USD" in en[1]["text"] and "English" in en[1]["text"]
    assert "2027-01-31" in pt[1]["text"] and "BRL" in pt[1]["text"] and "Brazilian Portuguese" in pt[1]["text"]
    # The clinic id never reaches the model.
    assert all("c1" not in block["text"] and "c2" not in block["text"] for block in en + pt)


def test_mock_models_read_the_same_values_from_the_blocks():
    blocks = agent.system_blocks(
        "rules", agent.CONTEXT_PROMPT.format(language="Brazilian Portuguese", currency="BRL", today="2026-12-10")
    )
    text = system_text(blocks)
    assert "Brazilian Portuguese" in text and "Currency: BRL" in text and "Today is 2026-12-10" in text
    assert system_text("plain") == "plain"


def test_cache_breakpoints_sit_after_the_stable_prefix(monkeypatch):
    sent = _capture(monkeypatch, EN)
    fixed, context = sent["system"]
    # Breakpoint 1: the end of the fixed block caches tools + fixed instructions.
    assert fixed["cache_control"] == {"type": "ephemeral"}
    assert "cache_control" not in context
    # Breakpoint 2: automatic, on the last block of every request (the tool loop's growing history).
    assert sent["cache_control"] == {"type": "ephemeral"}
    # Nothing before breakpoint 1 depends on the request: no date, clinic or language.
    prefix = json.dumps(sent["tools"]) + fixed["text"]
    for value in ("2026-12-10", "c1", "USD", "English"):
        assert value not in prefix


def test_result_adds_cache_usage_across_rounds():
    result = agent.Result(answer=None)
    for write, read in ((1800, 0), (0, 2100)):
        usage = SimpleNamespace(
            input_tokens=50, output_tokens=200, cache_creation_input_tokens=write, cache_read_input_tokens=read
        )
        result.add_usage(SimpleNamespace(usage=usage))
    # The mock models report no cache fields: they count as zero.
    result.add_usage(SimpleNamespace(usage=SimpleNamespace(input_tokens=1, output_tokens=1)))
    assert result.usage() == {
        "input_tokens": 101,
        "output_tokens": 401,
        "cache_creation_input_tokens": 1800,
        "cache_read_input_tokens": 2100,
    }


def test_search_tool_is_part_of_the_cached_prefix(monkeypatch):
    """The tools come first in the cached prefix: the retrieval tool is defined once, the same for every request."""
    en, pt = _capture(monkeypatch, EN), _capture(monkeypatch, PT)
    names = [t["name"] for t in en["tools"]]
    assert "search_clinic_docs" in names
    assert json.dumps(en["tools"]) == json.dumps(pt["tools"])
