"""The cached prefix (tools + fixed instructions) must not change with the date, language or currency."""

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
