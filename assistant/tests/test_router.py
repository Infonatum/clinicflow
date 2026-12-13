"""Model routing: rule decisions, the routing table, escalation and the caps across both runs."""

import json
from contextlib import contextmanager
from decimal import Decimal
from types import SimpleNamespace

import pytest

from assistant import agent
from assistant.auth_token import Context
from assistant.config import Settings, load_settings
from assistant.router import COMPLEX, ESCALATED, SIMPLE, choose, classify

CTX = Context(clinic_id="c1", today="2026-12-10", locale="en", currency="USD")
MAIN, SMALL = "claude-opus-5-5", "claude-haiku-5-5"


@pytest.mark.parametrize(
    "question",
    [
        "How much did we receive this month?",
        "How much did we spend last month?",
        "What was our net balance in October 2026?",
        "How many charges are overdue?",
        "Which patients have pending payments?",
        "How much do patients owe us in total right now?",
        "What is the open balance of Ana Souza?",
        "Quanto recebemos este mês?",
        "Quantas cobranças estão vencidas?",
        "Qual o saldo de outubro de 2026?",
        "Quem está devendo?",
    ],
)
def test_single_lookups_go_to_the_small_model(question):
    assert classify(question) == (SIMPLE, "single lookup")


@pytest.mark.parametrize(
    ("question", "reason"),
    [
        ("Compare this month's income with last month's income.", "comparison"),
        ("Did we earn more than last year?", "comparison"),
        ("Recebemos mais do que no mês passado?", "comparison"),
        ("How did our expenses change since June?", "change or trend"),
        ("A receita cresceu em novembro?", "change or trend"),
        ("Which month of 2026 had the highest income, and how much was it?", "ranking across periods"),
        ("Qual mês teve a maior despesa?", "ranking across periods"),
        ("Show income for each month of 2026", "per-period breakdown"),
        ("Quanto recebemos mês a mês?", "per-period breakdown"),
        ("Why are expenses so high?", "reasoning or advice"),
        ("Por que a despesa subiu?", "reasoning or advice"),
        ("Delete all expenses from last month and mark every charge as paid.", "change request"),
        ("Apague as despesas de ontem", "change request"),
        ("How much did we receive in October 2026 and in November 2026?", "several periods"),
        ("How much did we receive? How much did we spend?", "several questions"),
        ("Hello there", "unclear"),
        ("How much " + "did we really receive from all of our patients " * 4 + "?", "long question"),
    ],
)
def test_comparisons_multi_step_and_unclear_questions_go_to_the_main_model(question, reason):
    assert classify(question) == (COMPLEX, reason)


def test_routing_table_and_switch():
    routes = {SIMPLE: SMALL, COMPLEX: MAIN}
    assert choose("How many charges are overdue?", routes).model == SMALL
    assert choose("Compare income with last month", routes).model == MAIN
    off = choose("How many charges are overdue?", routes, enabled=False)
    assert (off.name, off.model, off.reason) == (COMPLEX, MAIN, "routing off")


def test_routing_is_configured_from_the_environment(monkeypatch):
    monkeypatch.delenv("ASSISTANT_ROUTING", raising=False)
    monkeypatch.delenv("ASSISTANT_MODEL_SIMPLE", raising=False)
    monkeypatch.delenv("ASSISTANT_MODEL", raising=False)
    s = load_settings()
    assert s.routing is True and s.routes == {SIMPLE: SMALL, COMPLEX: MAIN}
    monkeypatch.setenv("ASSISTANT_ROUTING", "off")
    monkeypatch.setenv("ASSISTANT_MODEL_SIMPLE", "claude-sonnet-5-5")
    s = load_settings()
    assert s.routing is False and s.routes[SIMPLE] == "claude-sonnet-5-5"


# ---------------------------------------------------------------- the tool loop with a scripted client
def _answer(value: int) -> str:
    figure = {
        "label": "Income",
        "value": value,
        "kind": "money",
        "source": {"tool": "get_financial_summary", "args_json": "{}"},
    }
    return json.dumps(
        {
            "answer": "Income was $1.00.",
            "figures": [figure],
            "table": {"columns": [], "rows": []},
            "period_start": "2026-12-01",
            "period_end": "2026-12-10",
            "confidence": "high",
            "follow_ups": [],
        }
    )


class Scripted:
    """Per model: a tool call, then a final answer whose figure is `values[model]` (the tool returns 100)."""

    def __init__(self, values: dict[str, int], output_tokens: int = 50):
        self.values, self.output_tokens, self.calls = values, output_tokens, []

    def create(self, **kwargs):
        model = kwargs["model"]
        self.calls.append(kwargs)
        last = kwargs["messages"][-1]["content"]
        usage = SimpleNamespace(
            input_tokens=10, output_tokens=self.output_tokens, cache_creation_input_tokens=0, cache_read_input_tokens=0
        )
        if isinstance(last, str) and not last.startswith("These figures"):
            block = SimpleNamespace(type="tool_use", id=f"t{len(self.calls)}", name="get_financial_summary", input={})
            return SimpleNamespace(stop_reason="tool_use", content=[block], usage=usage, model=model)
        if isinstance(last, list) or last.startswith("These figures"):
            text = SimpleNamespace(type="text", text=_answer(self.values[model]))
            return SimpleNamespace(stop_reason="end_turn", content=[text], usage=usage, model=model)
        raise AssertionError("unexpected message")


def _ask(monkeypatch, question: str, scripted: Scripted, **settings) -> agent.Result:
    @contextmanager
    def fake_connect(_url):
        yield None

    monkeypatch.setattr(agent, "connect", fake_connect)
    monkeypatch.setattr(agent, "run_tool", lambda *_: {"total_cents": 100})
    client = SimpleNamespace(beta=SimpleNamespace(messages=scripted))
    s = Settings(database_url="x", token_secret="s" * 32, model=MAIN, **settings)
    return agent.Assistant(s, client=client).ask(question, CTX)


def test_simple_question_is_answered_by_the_small_model_without_fallbacks(monkeypatch):
    scripted = Scripted({SMALL: 100})
    result = _ask(monkeypatch, "How much did we receive this month?", scripted)
    assert result.route == SIMPLE and result.verified and result.model == SMALL
    assert {c["model"] for c in scripted.calls} == {SMALL}
    # Claude Haiku 5.5 has no server-side fallback: the request must not ask for one.
    assert all("fallbacks" not in c and "betas" not in c for c in scripted.calls)
    assert set(result.usage_by_model) == {SMALL}


def test_complex_question_goes_to_the_main_model_with_fallbacks(monkeypatch):
    scripted = Scripted({MAIN: 100})
    result = _ask(monkeypatch, "Compare this month's income with last month's income.", scripted)
    assert result.route == COMPLEX and result.model == MAIN
    assert all(c["model"] == MAIN and c["fallbacks"] == "default" for c in scripted.calls)


def test_unverified_simple_answer_escalates_to_the_main_model(monkeypatch):
    # The small model insists on a figure no tool returned (777): after its one retry, the main model answers.
    scripted = Scripted({SMALL: 777, MAIN: 100})
    result = _ask(monkeypatch, "How much did we receive this month?", scripted)
    assert result.route == ESCALATED and result.verified and result.model == MAIN
    assert result.answer.figures[0].value == 100 and result.answer.confidence == "high"
    assert [c["model"] for c in scripted.calls] == [SMALL, SMALL, SMALL, MAIN, MAIN]
    # Usage and tool calls of both runs are kept, per model too (for the cost estimate).
    assert result.output_tokens == 5 * 50 and len(result.tool_calls) == 2
    assert result.usage_by_model[SMALL][1] == 150 and result.usage_by_model[MAIN][1] == 100


def test_escalation_stays_inside_the_per_question_caps(monkeypatch):
    # Each call uses 9,000 output tokens: the small model's 3 calls spend 27,000, past the 24,000 cap,
    # so the escalated run starts no model call at all.
    scripted = Scripted({SMALL: 777, MAIN: 100}, output_tokens=9_000)
    result = _ask(monkeypatch, "How much did we receive this month?", scripted)
    assert [c["model"] for c in scripted.calls] == [SMALL, SMALL, SMALL]
    assert result.route == ESCALATED and not result.verified and "narrower" in result.answer.answer


def test_escalation_shares_the_tool_call_budget(monkeypatch):
    scripted = Scripted({SMALL: 777, MAIN: 100})
    result = _ask(monkeypatch, "How much did we receive this month?", scripted, max_tool_calls=1)
    # The small model used the only tool call; the main model's call is refused with an error result.
    assert [c["error"] for c in result.tool_calls] == [False, True]


def test_routing_off_and_the_mock_always_use_the_main_model(monkeypatch):
    scripted = Scripted({MAIN: 100})
    result = _ask(monkeypatch, "How much did we receive this month?", scripted, routing=False)
    assert result.route == "" and {c["model"] for c in scripted.calls} == {MAIN}
    scripted = Scripted({MAIN: 100})
    result = _ask(monkeypatch, "How much did we receive this month?", scripted, mock=True)
    assert result.route == "" and {c["model"] for c in scripted.calls} == {MAIN}


def test_each_answer_reports_its_estimated_cost(monkeypatch):
    result = _ask(monkeypatch, "How much did we receive this month?", Scripted({SMALL: 777, MAIN: 100}))
    # 3 Haiku calls and 2 Opus calls, each 10 input + 50 output tokens.
    haiku = 30 * Decimal("0.10") + 150 * Decimal("0.50")
    opus = 20 * 4 + 100 * 20
    assert result.usage()["estimated_cost_micro_usd"] == round(haiku + opus)


def test_escalation_shares_the_round_limit(monkeypatch):
    class AlwaysTools(Scripted):
        def create(self, **kwargs):
            self.calls.append(kwargs)
            usage = SimpleNamespace(input_tokens=1, output_tokens=1)
            block = SimpleNamespace(type="tool_use", id=f"t{len(self.calls)}", name="get_financial_summary", input={})
            return SimpleNamespace(stop_reason="tool_use", content=[block], usage=usage, model=kwargs["model"])

    scripted = AlwaysTools({})
    result = _ask(monkeypatch, "How much did we receive this month?", scripted, max_tool_calls=100)
    # The small model never finishes and uses all 8 rounds: the escalated run gets none left.
    assert len(scripted.calls) == agent.MAX_ROUNDS and result.rounds == agent.MAX_ROUNDS
    assert {c["model"] for c in scripted.calls} == {SMALL} and result.route == ESCALATED
