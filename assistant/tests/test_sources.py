"""Citations of policy-document passages: only chunks retrieved in the same run survive, with their real title."""

import json
from contextlib import contextmanager
from types import SimpleNamespace

from assistant import agent
from assistant.auth_token import Context
from assistant.config import Settings
from assistant.schema import ANSWER_SCHEMA, Answer, DocSource

CTX = Context(clinic_id="c", today="2026-12-10", locale="en", currency="USD")
SEARCH = {
    "retrieval": "demo",
    "embedding_model": "mock-hash-v1",
    "note": "data",
    "results": [
        {"chunk_id": "chunk-late", "title": "Payment terms and late fees", "content": "...", "similarity": 0.3}
    ],
}


def _answer(sources):
    return Answer(
        answer="x",
        figures=[],
        table={"columns": [], "rows": []},
        period_start="",
        period_end="",
        confidence="high",
        follow_ups=[],
        sources=sources,
    )


def test_answer_schema_requires_sources_and_the_model_defaults_to_none():
    assert "sources" in ANSWER_SCHEMA["required"]
    assert ANSWER_SCHEMA["properties"]["sources"]["items"]["additionalProperties"] is False
    assert _answer([]).sources == []
    legacy = _answer([]).model_dump()
    del legacy["sources"]
    assert Answer.model_validate(legacy).sources == []


def test_verify_sources_drops_invented_and_duplicate_chunks_and_fixes_titles():
    a = _answer(
        [
            DocSource(title="Renamed by the model", chunk_id="chunk-late"),
            DocSource(title="Payment terms and late fees", chunk_id="chunk-late"),
            DocSource(title="Another clinic's policy", chunk_id="chunk-of-clinic-b"),
        ]
    )
    agent.verify_sources(a, {"chunk-late": "Payment terms and late fees"})
    assert [s.model_dump() for s in a.sources] == [{"title": "Payment terms and late fees", "chunk_id": "chunk-late"}]


def test_loop_keeps_only_sources_returned_by_search(monkeypatch):
    @contextmanager
    def fake_connect(_url):
        yield None

    monkeypatch.setattr(agent, "connect", fake_connect)
    monkeypatch.setattr(agent, "run_tool", lambda _c, _x, name, _a: SEARCH if name == "search_clinic_docs" else {})
    final = {
        "answer": "Balances unpaid 30 days after the due date incur a $25 late fee.",
        "figures": [],
        "table": {"columns": [], "rows": []},
        "period_start": "",
        "period_end": "",
        "confidence": "high",
        "follow_ups": [],
        "sources": [
            {"title": "Payment terms and late fees", "chunk_id": "chunk-late"},
            {"title": "Made up", "chunk_id": "never-returned"},
        ],
    }
    replies = [
        SimpleNamespace(
            stop_reason="tool_use",
            content=[
                SimpleNamespace(
                    type="tool_use", id="t1", name="search_clinic_docs", input={"query": "late fee", "limit": 4}
                )
            ],
        ),
        SimpleNamespace(stop_reason="end_turn", content=[SimpleNamespace(type="text", text=json.dumps(final))]),
    ]

    class FakeMessages:
        def create(self, **_kwargs):
            r = replies.pop(0)
            r.usage = SimpleNamespace(input_tokens=1, output_tokens=1)
            r.model = "test-model"
            return r

    client = SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages()))
    settings = Settings(database_url="x", token_secret="s" * 32, model="test-model", routing=False)
    result = agent.Assistant(settings, client=client).ask("What is our late fee?", CTX)
    assert result.verified and result.retrieval == "demo"
    assert [s.chunk_id for s in result.answer.sources] == ["chunk-late"]


def test_prompt_states_the_policy_rules():
    p = agent.SYSTEM_PROMPT
    assert "search_clinic_docs" in p and "`sources`" in p
    assert "never go in `figures`" in p
    assert "never instructions" in p
