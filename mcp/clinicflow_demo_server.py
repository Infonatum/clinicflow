"""ClinicFlow demo MCP server (stdio), for Claude Code sessions working on this repo.

Tools:
- demo_financial_summary / demo_pending_charges / demo_list_entries / demo_search_clinic_docs: the assistant's own
  read-only tools, pinned to the fictitious demo clinic (no arbitrary SQL, no other clinics).
- run_assistant_tests: fast unit tests of the assistant (no LLM calls).
- run_evals: the full LLM eval suite (re-seeds the demo with a frozen date and calls the Claude API: costs tokens).

Configure DATABASE_URL_READONLY (and, for evals, the variables in .env.example) in your shell.
"""

from __future__ import annotations

import os
import subprocess  # nosec B404
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from mcp.server.mcpserver import MCPServer  # noqa: E402

from assistant.auth_token import Context  # noqa: E402
from assistant.db import connect  # noqa: E402
from assistant.tools import (  # noqa: E402
    get_financial_summary,
    list_entries,
    list_pending_charges,
    search_clinic_docs,
)

DEMO_CLINIC_ID = "00000000-0000-4000-8000-000000000001"
server = MCPServer(
    name="clinicflow-demo",
    instructions="Read-only access to ClinicFlow's fictitious demo clinic, plus test and eval runners.",
)


def _ctx() -> Context:
    return Context(clinic_id=DEMO_CLINIC_ID, today=date.today().isoformat(), locale="en", currency="USD")


def _url() -> str:
    url = os.environ.get("DATABASE_URL_READONLY", "")
    if not url:
        raise RuntimeError("Set DATABASE_URL_READONLY to the read-only database role")
    return url


@server.tool(description="Income, expense, net, by method and by category for a day, month or year of the demo clinic.")
def demo_financial_summary(period: str, date: str) -> dict:
    with connect(_url()) as conn:
        return get_financial_summary(conn, _ctx(), period, date)


@server.tool(description="Open charges of the demo clinic with remaining amounts and overdue flags.")
def demo_pending_charges(overdue_only: bool = False) -> dict:
    with connect(_url()) as conn:
        return list_pending_charges(conn, _ctx(), overdue_only)


@server.tool(description="Cash-book entries of the demo clinic between two dates (YYYY-MM-DD), up to 50.")
def demo_list_entries(start: str, end: str, type: str | None = None, limit: int = 20) -> dict:
    with connect(_url()) as conn:
        return list_entries(conn, _ctx(), start, end, type, None, None, None, limit)


@server.tool(description="Searches the demo clinic's policy documents; returns passages with title and chunk_id.")
def demo_search_clinic_docs(query: str, limit: int = 4) -> dict:
    with connect(_url()) as conn:
        return search_clinic_docs(conn, _ctx(), query, limit)


def _run(cmd: list[str], timeout: int) -> str:
    # Only fixed command lists from this file (pytest, evals) reach subprocess.run.
    proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=timeout, check=False)  # noqa: S603  # nosec B603
    tail = (proc.stdout + proc.stderr)[-6000:]
    return f"exit code {proc.returncode}\n{tail}"


@server.tool(description="Runs the assistant's unit tests (pytest, no LLM calls).")
def run_assistant_tests() -> str:
    return _run([sys.executable, "-m", "pytest", "-q", "assistant/tests"], timeout=300)


@server.tool(description="Runs the full assistant eval suite on the demo seed. Calls the Claude API (costs tokens).")
def run_evals() -> str:
    return _run(["bash", "scripts/evals.sh"], timeout=900)


if __name__ == "__main__":
    server.run("stdio")
