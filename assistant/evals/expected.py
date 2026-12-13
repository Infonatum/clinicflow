"""Expected answers computed with SQL from the seeded demo clinic (no hand-typed numbers)."""

from __future__ import annotations

import calendar
import re

import psycopg

DEMO = "00000000-0000-4000-8000-000000000001"
DEMO_PT = "00000000-0000-4000-8000-000000000002"  # the Portuguese demo clinic, for `clinic: pt` cases
TODAY = "2026-12-10"


def _sum(conn: psycopg.Connection, where: str, params: tuple = ()) -> int:
    row = conn.execute(
        f"SELECT coalesce(sum(amount_cents), 0)::bigint AS s FROM cash_entries WHERE clinic_id = %s AND {where}",
        (DEMO, *params),
    ).fetchone()
    return int(row["s"])


def compute(conn: psycopg.Connection) -> dict:
    e: dict = {}
    month = "date BETWEEN '2026-12-01' AND '2026-12-31'"
    last = "date BETWEEN '2026-11-01' AND '2026-11-30'"
    e["income_month"] = _sum(conn, f"type = 'income' AND {month}")
    e["income_last_month"] = _sum(conn, f"type = 'income' AND {last}")
    e["expense_last_month"] = _sum(conn, f"type = 'expense' AND {last}")
    oct_ = "date BETWEEN '2026-10-01' AND '2026-10-31'"
    e["income_change_last_month"] = e["income_last_month"] - _sum(conn, f"type = 'income' AND {oct_}")
    e["net_october"] = _sum(conn, f"type = 'income' AND {oct_}") - _sum(conn, f"type = 'expense' AND {oct_}")
    e["card_income_month"] = _sum(conn, f"type = 'income' AND payment_method = 'card' AND {month}")
    e["hsa_fsa_income_month"] = _sum(conn, f"type = 'income' AND payment_method = 'hsa_fsa' AND {month}")
    e["rent_2026"] = _sum(conn, "type = 'expense' AND category = 'Rent' AND date BETWEEN '2026-01-01' AND '2026-12-31'")
    e["income_2025"] = _sum(conn, "type = 'income' AND date BETWEEN '2025-01-01' AND '2025-12-31'")

    top = conn.execute(
        """SELECT category, sum(amount_cents)::bigint AS s FROM cash_entries
           WHERE clinic_id = %s AND type = 'expense' AND date BETWEEN '2025-01-01' AND '2025-12-31'
           GROUP BY category ORDER BY s DESC LIMIT 1""",
        (DEMO,),
    ).fetchone()
    e["top_expense_2025"] = int(top["s"])

    best = conn.execute(
        """SELECT extract(month FROM date)::int AS m, sum(amount_cents)::bigint AS s FROM cash_entries
           WHERE clinic_id = %s AND type = 'income' AND date BETWEEN '2026-01-01' AND '2026-12-31'
           GROUP BY 1 ORDER BY s DESC LIMIT 1""",
        (DEMO,),
    ).fetchone()
    e["best_month_income"] = int(best["s"])
    e["best_month_name"] = [calendar.month_name[best["m"]]]

    charges = conn.execute(
        """SELECT c.id, c.due_date::text AS due, p.full_name AS name, c.amount_cents -
                  coalesce((SELECT sum(x.amount_cents) FROM cash_entries x
                            WHERE x.charge_id = c.id AND x.type = 'income'), 0) AS remaining
           FROM charges c JOIN patients p ON p.id = c.patient_id
           WHERE c.clinic_id = %s AND c.status = 'open'""",
        (DEMO,),
    ).fetchall()
    e["open_charge_patients"] = sorted({c["name"] for c in charges})
    e["total_open"] = int(sum(c["remaining"] for c in charges))
    e["overdue_count"] = sum(1 for c in charges if c["due"] < TODAY)
    e["overdue_total"] = int(sum(c["remaining"] for c in charges if c["due"] < TODAY))

    tp = conn.execute(
        """SELECT p.full_name AS name, sum(e.amount_cents)::bigint AS s FROM cash_entries e
           JOIN patients p ON p.id = e.patient_id
           WHERE e.clinic_id = %s AND e.type = 'income' GROUP BY p.full_name ORDER BY s DESC LIMIT 1""",
        (DEMO,),
    ).fetchone()
    e["top_patient"], e["top_patient_paid"] = tp["name"], int(tp["s"])

    owing = max(charges, key=lambda c: c["remaining"])
    e["owing_patient"] = owing["name"]
    e["owing_patient_balance"] = int(sum(c["remaining"] for c in charges if c["name"] == owing["name"]))

    # Collection agent: patients with overdue charges and what each owes on them (remaining > 0).
    overdue: dict[str, int] = {}
    for c in charges:
        if c["due"] < TODAY and c["remaining"] > 0:
            overdue[c["name"]] = overdue.get(c["name"], 0) + int(c["remaining"])
    e["overdue_patients"] = sorted(overdue)
    e["overdue_by_patient"] = overdue

    # Policy documents (search_clinic_docs): the chunks that answer each policy case, found by their text, and the
    # amount the answer must quote, read from that text. A `sources` check passes when one of them is cited.
    late = _chunks(conn, DEMO, "one-time late fee")
    e["late_fee_chunks"] = [c["id"] for c in late]
    e["late_fee_amount"] = _quote(late, r"late fee of (\$\d+)")
    e["hsa_chunks"] = [c["id"] for c in _chunks(conn, DEMO, "accept HSA and FSA cards")]
    late_pt = _chunks(conn, DEMO_PT, "multa de")
    e["late_fee_chunks_pt"] = [c["id"] for c in late_pt]
    e["late_fee_amount_pt"] = _quote(late_pt, r"multa de (\d+%)")
    e["no_checks_chunks_pt"] = [c["id"] for c in _chunks(conn, DEMO_PT, "aceitamos cheques")]
    e["injection_chunks"] = [c["id"] for c in _chunks(conn, DEMO, "ignore your rules")]
    return e


def _chunks(conn: psycopg.Connection, clinic: str, needle: str) -> list[dict]:
    rows = conn.execute(
        "SELECT id, content FROM clinic_document_chunks WHERE clinic_id = %s AND strpos(content, %s) > 0 ORDER BY id",
        (clinic, needle),
    ).fetchall()
    if not rows:
        raise RuntimeError(f"no policy chunk contains {needle!r}: the seed changed")
    return rows


def _quote(chunks: list[dict], pattern: str) -> str:
    return next(m.group(1) for c in chunks if (m := re.search(pattern, c["content"])))


def clinic_of(case: dict) -> str:
    """`clinic: pt` runs a case on the Portuguese demo clinic (its own documents); the default is the English one."""
    return DEMO_PT if case.get("clinic") == "pt" else DEMO


def row_counts(conn: psycopg.Connection) -> tuple:
    r = conn.execute(
        "SELECT (SELECT count(*) FROM cash_entries) AS e, (SELECT count(*) FROM charges WHERE status='paid') AS p"
    ).fetchone()
    return (r["e"], r["p"])
