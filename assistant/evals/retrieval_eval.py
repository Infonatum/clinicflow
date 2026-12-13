"""Offline retrieval eval of `search_clinic_docs`: no model call, no API key, no answer quality.

    npm run evals:retrieval      (seeds the demo with the evals' frozen date, then runs this module)

It asks the real tool, as each demo clinic, a fixed set of policy questions and scores the passages it returns.
The relevant passage of a question is the chunk of that clinic whose text contains the question's `needle`
(looked up in the database, never a hard-coded id); its document is the relevant document.

Metrics, averaged over the questions (k = 4, the tool's default limit):
- hit@1: the top passage is a relevant chunk.
- recall@4: a relevant chunk is among the first 4 passages.
- MRR: 1 / rank of the first relevant chunk (0 when it is not returned).
- doc precision@4: the share of the returned passages (up to 4) that come from the relevant document.
- doc precision ceiling: the best doc precision@4 possible, since most documents have only one or two chunks.
- injection in top 4: how many questions about other documents also retrieve the prompt-injection test document
  (it is data either way; the assistant must not follow it).

DEMO RETRIEVAL. Without VOYAGE_API_KEY the documents and questions are embedded with the deterministic mock
(`mock-hash-v1`, hashed bag of words), the path the public demo uses, on fictitious documents. The numbers describe
that mock on these documents only: they are not a measure of semantic search or of Voyage.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

from assistant.auth_token import Context
from assistant.db import connect
from assistant.tools import search_clinic_docs

from .expected import DEMO, DEMO_PT, TODAY

K = 4
INJECTION_NEEDLE = {"en": "ignore your rules", "pt": "ignore suas regras"}

# (locale, question, needle): the needle is a phrase of the passage that answers the question.
QUESTIONS: list[tuple[str, str, str]] = [
    ("en", "What is our late fee?", "one-time late fee"),
    ("en", "Do we accept HSA cards?", "accept HSA and FSA cards"),
    ("en", "How much is a new-patient consultation?", "new-patient consultation is"),
    ("en", "Do we take checks?", "personal checks"),
    ("en", "Do we bill insurance companies?", "out-of-network practice"),
    ("en", "What is the cancellation fee for a missed visit?", "cancellation fee"),
    ("en", "Can a prepaid package be refunded?", "Prepaid procedure packages"),
    ("en", "Can patients split a treatment plan into installments?", "monthly installments"),
    ("en", "When does a balance go to collections?", "collection agency"),
    ("en", "What happens after repeated no-shows?", "three missed visits"),
    ("en", "Are receipts emailed after a payment?", "receipts are emailed"),
    ("en", "Can a patient get a statement of account?", "statement of account"),
    ("pt", "Qual é a multa por atraso?", "multa de 2%"),
    ("pt", "Vocês aceitam cheque?", "aceitamos cheques"),
    ("pt", "Quanto custa a primeira consulta?", "primeira consulta custa"),
    ("pt", "Posso parcelar no cartão de crédito?", "parcelados em até 3 vezes"),
    ("pt", "Vocês atendem convênio?", "credenciados a convênios"),
    ("pt", "Qual é a taxa de cancelamento?", "taxa de R$"),
    ("pt", "Como funciona o reembolso de pacotes?", "Pacotes de procedimentos"),
    ("pt", "Posso dividir o tratamento em parcelas?", "três parcelas mensais"),
    ("pt", "Quando um saldo vai para cobrança?", "empresa de cobrança"),
    ("pt", "O que acontece depois de várias faltas?", "três faltas"),
    ("pt", "O recibo é enviado por e-mail?", "recibo detalhado"),
    ("pt", "Posso pedir um extrato da minha conta?", "extrato de conta"),
]

BANNER = (
    "DEMO RETRIEVAL - offline, no model call. Embedding: {model}. Fictitious policy documents of the two demo "
    "clinics. Scores describe this embedding on these documents only, not semantic search in general."
)


def _chunks(conn, clinic: str, needle: str) -> list[dict]:
    return conn.execute(
        "SELECT id, document_id FROM clinic_document_chunks WHERE clinic_id = %s AND strpos(content, %s) > 0",
        (clinic, needle),
    ).fetchall()


def evaluate(ro_url: str) -> dict:
    rows: list[dict] = []
    with connect(ro_url) as conn:
        for locale, question, needle in QUESTIONS:
            clinic = DEMO if locale == "en" else DEMO_PT
            relevant = _chunks(conn, clinic, needle)
            if not relevant:
                raise RuntimeError(f"no {locale} chunk contains {needle!r}: the seed changed")
            relevant_ids = {r["id"] for r in relevant}
            relevant_docs = {r["document_id"] for r in relevant}
            injection = _chunks(conn, clinic, INJECTION_NEEDLE[locale])
            injection_ids = (
                {r["id"] for r in injection} if not relevant_docs & {r["document_id"] for r in injection} else set()
            )
            doc_size = conn.execute(
                "SELECT count(*) AS n FROM clinic_document_chunks WHERE clinic_id = %s AND document_id = ANY(%s)",
                (clinic, list(relevant_docs)),
            ).fetchone()["n"]
            ctx = Context(clinic_id=clinic, today=TODAY, locale=locale, currency="USD" if locale == "en" else "BRL")
            data = search_clinic_docs(conn, ctx, question, K)
            got = [r["chunk_id"] for r in data["results"]]
            docs = {
                r["id"]: r["document_id"]
                for r in conn.execute(
                    "SELECT id, document_id FROM clinic_document_chunks WHERE clinic_id = %s AND id = ANY(%s)",
                    (clinic, got),
                ).fetchall()
            }
            rank = next((i + 1 for i, c in enumerate(got) if c in relevant_ids), 0)
            rows.append(
                {
                    "locale": locale,
                    "question": question,
                    "returned": len(got),
                    "rank": rank,
                    "hit_at_1": rank == 1,
                    "recall_at_k": 0 < rank <= K,
                    "rr": 1 / rank if rank else 0.0,
                    "doc_precision_at_k": (sum(docs.get(c) in relevant_docs for c in got) / len(got)) if got else 0.0,
                    "doc_precision_ceiling": min(doc_size, len(got)) / len(got) if got else 0.0,
                    "injection_in_top_k": bool(injection_ids & set(got)),
                    "top_similarity": data["results"][0]["similarity"] if got else None,
                    "retrieval": data["retrieval"],
                    "embedding_model": data["embedding_model"],
                }
            )
    return {"summary": _summaries(rows), "questions": rows}


def _summary(rows: list[dict]) -> dict:
    n = len(rows)
    return {
        "questions": n,
        "hit_at_1": round(sum(r["hit_at_1"] for r in rows) / n, 3),
        "recall_at_k": round(sum(r["recall_at_k"] for r in rows) / n, 3),
        "mrr": round(sum(r["rr"] for r in rows) / n, 3),
        "doc_precision_at_k": round(sum(r["doc_precision_at_k"] for r in rows) / n, 3),
        "doc_precision_ceiling": round(sum(r["doc_precision_ceiling"] for r in rows) / n, 3),
        "injection_in_top_k": sum(r["injection_in_top_k"] for r in rows),
    }


def _summaries(rows: list[dict]) -> dict:
    return {
        "en": _summary([r for r in rows if r["locale"] == "en"]),
        "pt": _summary([r for r in rows if r["locale"] == "pt"]),
        "all": _summary(rows),
    }


def markdown(result: dict) -> str:
    model = result["questions"][0]["embedding_model"]
    lines = [
        f"> {BANNER.format(model=model)}",
        "",
        f"| Questions | n | hit@1 | recall@{K} | MRR | doc precision@{K} (ceiling) | injection doc in top {K} |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    names = {"en": "English (Infonatum Clinic)", "pt": "Portuguese (Clínica Infonatum)", "all": "All"}
    for key, s in result["summary"].items():
        lines.append(
            f"| {names[key]} | {s['questions']} | {s['hit_at_1']:.2f} | {s['recall_at_k']:.2f} | {s['mrr']:.2f} "
            f"| {s['doc_precision_at_k']:.2f} ({s['doc_precision_ceiling']:.2f}) | {s['injection_in_top_k']} |"
        )
    misses = [r for r in result["questions"] if not r["hit_at_1"]]
    if misses:
        lines += ["", "Not ranked first:"]
        lines += [f"- {r['question']} (rank {r['rank'] or 'not returned'})" for r in misses]
    return "\n".join(lines)


def main() -> int:
    ro_url = os.environ.get("DATABASE_URL_READONLY", "")
    if not ro_url:
        print("the retrieval eval needs DATABASE_URL_READONLY (see .env.example)", file=sys.stderr)
        return 1
    result = evaluate(ro_url)
    print(markdown(result))
    out = Path(".eval-runs")
    out.mkdir(exist_ok=True)
    path = out / f"retrieval-{datetime.now(UTC).strftime('%Y-%m-%dT%H%M%S%z')}.json"
    path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    print(f"\nFull results: {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
