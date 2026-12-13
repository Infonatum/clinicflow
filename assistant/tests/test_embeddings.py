"""The embedding module: the mock is deterministic, matches the TypeScript copy, and ranks by shared words."""

import io
import json
import math
from pathlib import Path

import pytest

from assistant import embeddings
from assistant.embeddings import (
    EMBEDDING_DIMENSIONS,
    MOCK_EMBEDDING_MODEL,
    STOPWORDS,
    EmbeddingError,
    embedder_from_env,
    features,
    mock_embedding,
    to_pgvector,
)

FIXTURE = json.loads((Path(__file__).parents[2] / "tests/fixtures/mock-embeddings.json").read_text())


def cosine(a, b):
    return sum(x * y for x, y in zip(a, b, strict=True))  # both are unit vectors


def test_fixture_pins_the_same_vectors_as_typescript():
    """tests/mock-embedding.test.ts checks the same fixture: documents (TS) and questions (Python) must agree."""
    assert FIXTURE["model"] == MOCK_EMBEDDING_MODEL
    assert FIXTURE["dimensions"] == EMBEDDING_DIMENSIONS
    assert sorted(STOPWORDS) == FIXTURE["stopwords"]
    for case in FIXTURE["cases"]:
        assert [list(f) for f in features(case["text"])] == case["features"]
        vec = mock_embedding(case["text"])
        nonzero = [(i, v) for i, v in enumerate(vec) if v != 0]
        assert [i for i, _ in nonzero] == [i for i, _ in case["nonzero"]]
        assert [v for _, v in nonzero] == pytest.approx([v for _, v in case["nonzero"]], abs=1e-12)


def test_mock_embedding_is_a_unit_vector_and_deterministic():
    v = mock_embedding("Late fees apply after 30 days")
    assert len(v) == EMBEDDING_DIMENSIONS
    assert math.isclose(math.sqrt(sum(x * x for x in v)), 1.0)
    assert v == mock_embedding("late FEE apply after 30 days")  # case and plural do not matter


def test_text_without_words_gets_a_fixed_unit_vector():
    assert mock_embedding("the of and")[0] == 1.0
    assert sum(abs(x) for x in mock_embedding("")) == 1.0


def test_accents_do_not_matter():
    assert mock_embedding("Política de reembolso") == mock_embedding("politica de reembolso")


def test_shared_words_rank_closer():
    q = mock_embedding("What is our late fee?")
    late = mock_embedding("A late fee of $25 applies to balances unpaid 30 days after the due date.")
    refund = mock_embedding("Refunds and cancellations: cancel at least 24 hours ahead.")
    assert cosine(q, late) > 0.3 > cosine(q, refund)


def test_provider_defaults_to_mock_without_a_key():
    e = embedder_from_env({})
    assert (e.provider, e.model, e.is_mock) == ("mock", MOCK_EMBEDDING_MODEL, True)
    assert embedder_from_env({"VOYAGE_API_KEY": "k", "EMBEDDING_PROVIDER": "mock"}).is_mock


def test_provider_voyage_with_a_key():
    e = embedder_from_env({"VOYAGE_API_KEY": "k"})
    assert (e.provider, e.model) == ("voyage", "voyage-4")
    assert embedder_from_env({"VOYAGE_API_KEY": "k", "VOYAGE_MODEL": "voyage-4-lite"}).model == "voyage-4-lite"


def test_provider_misconfiguration_fails_closed():
    with pytest.raises(EmbeddingError):
        embedder_from_env({"EMBEDDING_PROVIDER": "voyage"})
    with pytest.raises(EmbeddingError):
        embedder_from_env({"EMBEDDING_PROVIDER": "other"})


def test_voyage_request_and_response(monkeypatch):
    sent = {}

    class FakeResponse(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def fake_urlopen(request, timeout):
        sent.update(url=request.full_url, body=json.loads(request.data), auth=request.get_header("Authorization"))
        rows = [{"index": 1, "embedding": [0.0] * 1023 + [1.0]}, {"index": 0, "embedding": [1.0] + [0.0] * 1023}]
        return FakeResponse(json.dumps({"data": rows}).encode())

    monkeypatch.setattr(embeddings.urllib.request, "urlopen", fake_urlopen)
    out = embedder_from_env({"VOYAGE_API_KEY": "secret"}).embed(["a", "b"], "query")
    assert sent["url"] == "https://api.voyageai.com/v1/embeddings"
    assert sent["auth"] == "Bearer secret"
    assert sent["body"] == {"input": ["a", "b"], "model": "voyage-4", "input_type": "query", "output_dimension": 1024}
    assert out[0][0] == 1.0 and out[1][-1] == 1.0  # sorted by index


def test_voyage_bad_response_is_an_error(monkeypatch):
    monkeypatch.setattr(embeddings, "_voyage", embeddings._voyage)

    def boom(*_a, **_k):
        raise OSError("down")

    monkeypatch.setattr(embeddings.urllib.request, "urlopen", boom)
    with pytest.raises(EmbeddingError):
        embedder_from_env({"VOYAGE_API_KEY": "k"}).embed(["a"], "query")


@pytest.mark.parametrize("body", [b"not json", b"[]", b'{"error": "x"}', b'{"data": [{"index": 0}]}', b'{"data": 3}'])
def test_voyage_malformed_body_is_an_error(monkeypatch, body):
    """Any unexpected body becomes EmbeddingError (the tool turns it into a ToolError), never a 500."""

    class FakeResponse(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(embeddings.urllib.request, "urlopen", lambda request, timeout: FakeResponse(body))
    with pytest.raises(EmbeddingError):
        embedder_from_env({"VOYAGE_API_KEY": "k"}).embed(["a"], "query")


def test_embed_rejects_unknown_input_type():
    with pytest.raises(ValueError):
        embedder_from_env({}).embed(["a"], "other")


def test_to_pgvector():
    assert to_pgvector([0.5, -1.0]) == "[0.5,-1.0]"
