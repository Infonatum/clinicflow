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
