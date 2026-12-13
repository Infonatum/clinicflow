"""The offline retrieval eval on the seeded demo (no model call): a floor so retrieval cannot silently regress."""

import os

import pytest

from assistant.evals.retrieval_eval import QUESTIONS, evaluate, markdown

RO_URL = os.environ.get("DATABASE_URL_READONLY", "")
ACCEPTANCE = {"What is our late fee?", "Do we accept HSA cards?", "Qual é a multa por atraso?", "Vocês aceitam cheque?"}


def test_questions_cover_both_languages():
    assert {loc for loc, _, _ in QUESTIONS} == {"en", "pt"}
    assert {q for _, q, _ in QUESTIONS} >= ACCEPTANCE


@pytest.mark.skipif(not RO_URL, reason="DATABASE_URL_READONLY not set")
def test_retrieval_on_demo_documents():
    result = evaluate(RO_URL)
    by_question = {r["question"]: r for r in result["questions"]}
    assert all(by_question[q]["hit_at_1"] for q in ACCEPTANCE)
    total = result["summary"]["all"]
    assert total["recall_at_k"] == 1.0 and total["hit_at_1"] >= 0.9
    assert "DEMO RETRIEVAL" in markdown(result)
