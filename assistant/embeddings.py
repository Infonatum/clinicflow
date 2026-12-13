"""Text embeddings for policy-document retrieval (search_clinic_docs).

An embedding turns a text into a vector of EMBEDDING_DIMENSIONS numbers so that texts about the same thing point in
similar directions; retrieval ranks chunks by cosine distance (pgvector's `<=>`) to the question's vector.

Two providers, chosen by environment variable (same rule as src/server/embeddings.ts, which embeds the documents):
- "voyage": Voyage AI's REST API (VOYAGE_MODEL, default voyage-4), used only when VOYAGE_API_KEY is set.
- "mock" (default without a key): a deterministic hashed bag of words. Each word and each pair of neighbouring words
  is hashed (FNV-1a) to one of the dimensions with a +1 or -1 sign, then the vector is L2-normalized. Two texts are
  close when they share words, not meaning ("late fee" finds "late fee", not "penalty"). It needs no network and no
  key, so the demo, the tests and the mock model use it. The UI labels its results as demo retrieval.

The mock must give byte-for-byte the same features as the TypeScript copy (src/lib/mock-embedding.ts): the documents
are embedded there and the questions here. tests/fixtures/mock-embeddings.json pins both.

A query is only compared with chunks embedded by the same model (`embedding_model` column): vectors from different
models live in different spaces.
"""

from __future__ import annotations

import json
import math
import os
import re
import unicodedata
import urllib.request
from dataclasses import dataclass

EMBEDDING_DIMENSIONS = 1024
MOCK_EMBEDDING_MODEL = "mock-hash-v1"
DEFAULT_VOYAGE_MODEL = "voyage-4"
VOYAGE_URL = "https://api.voyageai.com/v1/embeddings"

# Function words that carry no meaning for retrieval, in English and Portuguese (already without accents).
# Keep in sync with src/lib/mock-embedding.ts (the fixture test checks both lists).
STOPWORDS = frozenset(
    """
    a an and are as at be by can could do does for from had has have how i if in is it its may me my no not of on
    or our per please should so than that the their them then there these they this to us was we were what when
    where which who why will with would you your
    ao aos as com como da das de do dos e ela ele em entre essa esse esta este eu foi ha isso mais mas me meu minha
    na nas no nos nossa nosso o os ou para pela pelo por pode qual quais quando que se sem ser seu sua sao tem um uma
    voce voces
    """.split()  # noqa: SIM905 - one word list, easy to compare with the TypeScript copy
)

_TOKEN = re.compile(r"[a-z0-9]+")


def normalize(text: str) -> str:
    """Lowercase, accents removed (NFKD without combining marks): "Política" -> "politica"."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def _stem(token: str) -> str:
    # A light plural strip that works for both languages: "fees" -> "fee", "multas" -> "multa".
    return token[:-1] if len(token) > 3 and token.endswith("s") and not token.endswith("ss") else token


def tokens(text: str) -> list[str]:
    return [_stem(t) for t in _TOKEN.findall(normalize(text)) if len(t) > 1 and t not in STOPWORDS]


def features(text: str) -> list[tuple[str, float]]:
    """The weighted features of a text: each word (1.0) and each pair of neighbouring words (0.5)."""
    words = tokens(text)
    return [(w, 1.0) for w in words] + [(f"{a} {b}", 0.5) for a, b in zip(words, words[1:], strict=False)]


def fnv1a(value: str) -> int:
    """32-bit FNV-1a over the UTF-8 bytes: simple, stable across languages, no seed."""
    h = 0x811C9DC5
    for byte in value.encode():
        h ^= byte
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def mock_embedding(text: str) -> list[float]:
    vec = [0.0] * EMBEDDING_DIMENSIONS
    for feature, weight in features(text):
        h = fnv1a(feature)
        vec[h % EMBEDDING_DIMENSIONS] += -weight if (h >> 16) & 1 else weight
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0:
        # No searchable words: a fixed unit vector (a zero vector has no direction, and the column rejects it).
        vec[0] = 1.0
        return vec
    return [v / norm for v in vec]


class EmbeddingError(Exception):
    """The embedding provider failed or is misconfigured."""


@dataclass(frozen=True)
class Embedder:
    """Embeds texts with one provider. `model` is what the chunks' `embedding_model` column must match."""

    provider: str  # "mock" | "voyage"
    model: str
    api_key: str = ""

    @property
    def is_mock(self) -> bool:
        return self.provider == "mock"

    def embed(self, texts: list[str], input_type: str) -> list[list[float]]:
        """input_type is "query" (a question) or "document" (a chunk); Voyage words them differently."""
        if input_type not in ("query", "document"):
            raise ValueError("input_type must be query or document")
        if self.is_mock:
            return [mock_embedding(t) for t in texts]
        return _voyage(texts, input_type, self.model, self.api_key)


def embedder_from_env(env: dict[str, str] | None = None) -> Embedder:
    """EMBEDDING_PROVIDER (mock | voyage); by default voyage when VOYAGE_API_KEY is set, otherwise mock."""
    env = dict(os.environ) if env is None else env
    key = env.get("VOYAGE_API_KEY", "")
    provider = (env.get("EMBEDDING_PROVIDER") or ("voyage" if key else "mock")).lower()
    if provider == "mock":
        return Embedder("mock", MOCK_EMBEDDING_MODEL)
    if provider == "voyage":
        if not key:
            raise EmbeddingError("EMBEDDING_PROVIDER=voyage needs VOYAGE_API_KEY")
        return Embedder("voyage", env.get("VOYAGE_MODEL") or DEFAULT_VOYAGE_MODEL, key)
    raise EmbeddingError("EMBEDDING_PROVIDER must be mock or voyage")


def _voyage(texts: list[str], input_type: str, model: str, api_key: str) -> list[list[float]]:
    body = json.dumps(
        {"input": texts, "model": model, "input_type": input_type, "output_dimension": EMBEDDING_DIMENSIONS}
    ).encode()
    request = urllib.request.Request(  # noqa: S310 - fixed https URL, never from input
        VOYAGE_URL,
        data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:  # nosec B310 # noqa: S310 - fixed https URL
            data = json.load(response)
    except (OSError, ValueError) as exc:  # network, HTTP status, or a body that is not JSON
        raise EmbeddingError("embedding request failed") from exc
    try:
        vectors = [list(row["embedding"]) for row in sorted(data["data"], key=lambda r: r["index"])]
    except (KeyError, TypeError) as exc:
        raise EmbeddingError("unexpected embedding response") from exc
    if len(vectors) != len(texts) or any(len(v) != EMBEDDING_DIMENSIONS for v in vectors):
        raise EmbeddingError("unexpected embedding response")
    return vectors


def to_pgvector(vec: list[float]) -> str:
    """The text form pgvector parses: '[0.1,0.2,...]' (cast with ::vector in SQL)."""
    return "[" + ",".join(repr(float(v)) for v in vec) + "]"
