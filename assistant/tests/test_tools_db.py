"""Tool queries against a seeded database (frozen reference date). Skipped without a database."""

import os

import psycopg
import pytest

from assistant.auth_token import Context
from assistant.db import connect
from assistant.tools import ToolError, get_financial_summary, list_entries, list_pending_charges, run_tool

RO_URL = os.environ.get("DATABASE_URL_READONLY", "")
DEMO = "00000000-0000-4000-8000-000000000001"
pytestmark = pytest.mark.skipif(not RO_URL, reason="DATABASE_URL_READONLY not set")


@pytest.fixture
def conn():
    with connect(RO_URL) as c:
        yield c


def ctx(clinic=DEMO):
    return Context(clinic_id=clinic, today="2026-12-10", locale="en", currency="USD")


def test_summary_totals_match_sql(conn):
    s = get_financial_summary(conn, ctx(), "year", "2026-05-01")
    row = conn.execute(
        "SELECT coalesce(sum(amount_cents) FILTER (WHERE type='income'),0) AS i, "
        "coalesce(sum(amount_cents) FILTER (WHERE type='expense'),0) AS e FROM cash_entries "
        "WHERE clinic_id=%s AND date BETWEEN '2026-01-01' AND '2026-12-31'",
        (DEMO,),
    ).fetchone()
    assert (s["income_cents"], s["expense_cents"]) == (row["i"], row["e"])
    assert len(s["rows"]) == 12
    assert sum(r["income"] for r in s["rows"]) == s["income_cents"]
    assert sum(s["income_by_method"].values()) == s["income_cents"]


def test_other_clinic_sees_nothing(conn):
    s = get_financial_summary(conn, ctx("someone-else"), "year", "2026-05-01")
    assert s["income_cents"] == 0
    assert list_pending_charges(conn, ctx("someone-else"))["count"] == 0


def test_filters_and_validation(conn):
    rent = list_entries(conn, ctx(), "2026-01-01", "2026-12-31", "expense", None, "rent", None, 50)
    assert rent["count"] >= 11
    assert all(e["category"] == "Rent" for e in rent["entries"])
    with pytest.raises(ToolError):
        run_tool(conn, ctx(), "list_entries", {"start": "2026-13-01", "end": "2026-12-31", "limit": 5})
    with pytest.raises(ToolError):
        run_tool(conn, ctx(), "drop_tables", {})


def test_readonly_role_cannot_write(conn):
    with pytest.raises(psycopg.Error):
        conn.execute("DELETE FROM cash_entries")


def test_readonly_role_cannot_read_auth_tables():
    with psycopg.connect(RO_URL) as c, pytest.raises(psycopg.errors.InsufficientPrivilege):
        c.execute('SELECT * FROM "account" LIMIT 1')


def test_readonly_role_reads_chunks_and_document_titles_only():
    """search_clinic_docs needs the chunks and the document titles; the whole document body stays out of reach."""
    with psycopg.connect(RO_URL) as c:
        c.execute("SELECT id, clinic_id, chunk_index, content, embedding_model FROM clinic_document_chunks LIMIT 1")
        c.execute("SELECT id, clinic_id, title, locale FROM clinic_documents LIMIT 1")
    with psycopg.connect(RO_URL) as c, pytest.raises(psycopg.errors.InsufficientPrivilege):
        c.execute("SELECT body FROM clinic_documents LIMIT 1")
    with psycopg.connect(RO_URL) as c, pytest.raises(psycopg.errors.InsufficientPrivilege):
        c.execute("SELECT * FROM clinic_documents LIMIT 1")


def test_readonly_role_cannot_write_documents(conn):
    with pytest.raises(psycopg.Error):
        conn.execute("DELETE FROM clinic_document_chunks")


# ---------------------------------------------------------------- search_clinic_docs (policy-document RAG)
def test_search_finds_the_late_fee_passage(conn):
    from assistant.tools import numbers_in, search_clinic_docs

    r = search_clinic_docs(conn, ctx(), "What is our late fee?", 3)
    assert r["retrieval"] == "demo" and r["embedding_model"] == "mock-hash-v1"
    top = r["results"][0]
    assert top["title"] == "Payment terms and late fees"
    assert "late fee of $25" in top["content"]
    # Passages carry no integers, so they can never make a money figure look verified.
    assert numbers_in(r) == set()


def test_search_finds_hsa_in_the_payment_methods_document(conn):
    from assistant.tools import search_clinic_docs

    top = search_clinic_docs(conn, ctx(), "Do we accept HSA cards?", 4)["results"][0]
    assert top["title"] == "Price list and accepted payment methods"
    assert "HSA and FSA cards" in top["content"]


def test_search_returns_only_the_callers_clinic(conn):
    """The Portuguese template has the same kind of documents: none of them may reach the English clinic."""
    from assistant.tools import search_clinic_docs

    ids = [x["chunk_id"] for x in search_clinic_docs(conn, ctx(), "late fee refund payment card", 8)["results"]]
    assert ids
    owners = conn.execute("SELECT DISTINCT clinic_id FROM clinic_document_chunks WHERE id = ANY(%s)", (ids,)).fetchall()
    assert [o["clinic_id"] for o in owners] == [DEMO]
    assert search_clinic_docs(conn, ctx("someone-else"), "What is our late fee?", 8)["results"] == []


def test_search_validates_arguments(conn):
    from assistant.tools import search_clinic_docs

    for bad in ("", " ", "x", "y" * 301, None):
        with pytest.raises(ToolError):
            search_clinic_docs(conn, ctx(), bad, 4)
    for bad in ("4", 2.5, True):
        with pytest.raises(ToolError):
            search_clinic_docs(conn, ctx(), "late fee", bad)
    assert len(search_clinic_docs(conn, ctx(), "late fee payment refund card cancel", 100)["results"]) <= 8
    assert len(search_clinic_docs(conn, ctx(), "late fee", 0)["results"]) == 1
    with pytest.raises(ToolError):
        run_tool(conn, ctx(), "search_clinic_docs", {"query": "late fee", "clinic_id": DEMO})


OWNER_URL = os.environ.get("DATABASE_URL", "")


@pytest.mark.skipif(not OWNER_URL, reason="DATABASE_URL (owner) not set")
def test_search_is_exact_with_many_clinics_sharing_vectors():
    """Why search_clinic_docs does exact per-clinic search and the schema has no HNSW index (dropped in 0009).

    100 sandbox-like clinics hold the same vectors. An HNSW scan (index built here, rolled back) filters by clinic
    after collecting its ef_search candidates, which are mostly other clinics' copies, so it loses the clinic's
    matching chunks; the tool finds them all. (hnsw.iterative_scan recovers some of them, but how many depends on the
    randomly built graph: it lost chunks in some runs and not in others, so it is not asserted here.)"""
    from assistant.embeddings import mock_embedding, to_pgvector
    from assistant.tools import search_clinic_docs

    question = "late fee payment refund card cancel receipt"
    clones = [f"hnsw-test-{i:03d}" for i in range(100)]
    with psycopg.connect(OWNER_URL, row_factory=psycopg.rows.dict_row) as owner:
        owner.execute("DELETE FROM clinics WHERE id LIKE 'hnsw-test-%'")
        for c in clones:
            owner.execute("INSERT INTO clinics (id, name) VALUES (%s, 'HNSW test')", (c,))
            owner.execute(
                "INSERT INTO clinic_documents (id, clinic_id, title, locale, body) "
                "SELECT %s || id, %s, title, locale, body FROM clinic_documents WHERE clinic_id = %s",
                (c, c, DEMO),
            )
            owner.execute(
                "INSERT INTO clinic_document_chunks (id, document_id, clinic_id, chunk_index, content, embedding, "
                "embedding_model) SELECT %s || id, %s || document_id, %s, chunk_index, content, embedding, "
                "embedding_model FROM clinic_document_chunks WHERE clinic_id = %s",
                (c, c, c, DEMO),
            )
        owner.commit()
        try:
            target = clones[57]
            exact = search_clinic_docs(owner, ctx(target), question, 8)["results"]
            assert len(exact) >= 5
            assert all(r["chunk_id"].startswith(target) for r in exact)
            # The same ranking through an HNSW index (forced: no btree, no sequential scan), all 8 nearest wanted.
            # Both DDL statements are rolled back below.
            owner.execute(
                "CREATE INDEX clinic_document_chunks_embedding_hnsw ON clinic_document_chunks "
                "USING hnsw (embedding vector_cosine_ops)"
            )
            owner.execute("DROP INDEX clinic_document_chunks_clinic_model_idx")
            owner.execute("SET LOCAL enable_seqscan = off")
            owner.execute("SET LOCAL enable_bitmapscan = off")
            owner.execute("SET LOCAL hnsw.iterative_scan = off")  # the default
            hnsw_sql = (
                "SELECT id FROM clinic_document_chunks WHERE clinic_id = %s ORDER BY embedding <=> %s::vector LIMIT 8"
            )
            vector = to_pgvector(mock_embedding(question))
            plan = " ".join(r["QUERY PLAN"] for r in owner.execute("EXPLAIN " + hnsw_sql, (target, vector)))
            assert "clinic_document_chunks_embedding_hnsw" in plan
            approximate = owner.execute(hnsw_sql, (target, vector)).fetchall()
            assert len(approximate) < len(exact)  # the approximate scan loses passages of this clinic
            # The tool's own query never goes through the HNSW index, whatever the planner settings.
            assert search_clinic_docs(owner, ctx(target), question, 8)["results"] == exact
        finally:
            owner.rollback()  # first, so a failed assertion can never commit the index DDL above
            owner.execute("DELETE FROM clinics WHERE id LIKE 'hnsw-test-%'")
            owner.commit()
