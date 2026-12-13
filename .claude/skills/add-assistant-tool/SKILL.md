---

name: add-assistant-tool
description: Add or change a read-only tool of the "Ask your finances" assistant (assistant/tools.py). Use when the assistant needs a new kind of data, or when changing a tool's arguments, query or output, so it stays read-only, pinned to the caller's clinic, tested and covered by the mock model and the evals.
---

# Adding an assistant tool

The assistant (`assistant/`) is a Claude tool loop over Postgres through a **read-only role**. The model never
sees or chooses the clinic: every tool receives a `Context` (`assistant/auth_token.py`) whose `clinic_id` comes
from the signed token, and every figure in an answer must match a tool output (`agent.py` verifies it).

## Rules

- Read only. A tool runs `SELECT`s and nothing else; the read-only role (`READONLY_ROLE`, grants in
  `scripts/migrate.ts`) only has `SELECT ON clinics, patients, charges, cash_entries, clinic_document_chunks` and
  `SELECT (id, clinic_id, title, locale) ON clinic_documents` (column grant: never the document `body`). A tool
  that needs another table needs a grant there, and that grant needs the `migration-reviewer` subagent's review.
  Never auth tables.
- Every query filters by `clinic_id = %s` with `ctx.clinic_id`, including joins and subqueries. Never accept a
  clinic id, SQL fragment, column or table name from the model. Use `%s` parameters only, no f-strings with input.
- Validate every argument and raise `ToolError` with a short message (dates through `_iso`, enums against
  `METHODS`, ids truncated, `limit` clamped). The error goes back to the model as `is_error`.
- Return amounts as integer cents and counts as integers, so `numbers_in` can verify the figures. Bound list
  sizes (`LIMIT`) and return totals of all matching rows next to the truncated list.
- Financial rules must match `src/lib/finance.ts` (see the module docstring of `tools.py`).
- No clinical data: only financial and administrative fields.

## Steps

1. `assistant/tools.py`: add the definition to `TOOL_DEFINITIONS` (`"strict": True`, input schema built with
   `_schema(...)` so it is closed and every property required; nullable optionals use `["string", "null"]`),
   a description that says when to use it and that amounts are cents, the implementation
   `def name(conn, ctx, ...) -> dict`, and its entry in `_IMPL`.
2. `assistant/mock_model.py`: route questions to it in `plan()` (keywords in English and Portuguese, placed
   before the catch-all summary) and add a branch in `compose()` that builds the answer, figures and table only
   from the tool result, in both locales. Without it the mock raises `no composer for <tool>`.
3. Tests in `assistant/tests/`:
   - `test_tools_db.py`: the result matches an independent SQL query on the demo clinic, and a second
     `Context` (`ctx("someone-else")`) gets nothing. Add bad-argument cases that raise `ToolError`.
   - `test_mock_model.py`: `test_plan_routes_questions` cases (en and pt) and a loop test on `fake_db`.
   - `test_unit.py::test_strict_tool_schemas_are_closed` covers the schema automatically; run it.
4. If the demo MCP server should expose it, add a `demo_<name>` tool in `mcp/clinicflow_demo_server.py`
   (it always uses the demo clinic's `Context`) and a row in the README's MCP tool table.
5. Add at least one eval case that needs the new tool: follow the `add-eval-case` skill
   (`checks: { figure: ..., tools: [<name>] }`).
6. Run `.venv/bin/ruff check . && .venv/bin/ruff format .` and `npm run test:py` (DB tests need
   `DATABASE_URL_READONLY` and a seed with `SEED_REFERENCE_DATE=2026-12-10 npm run db:seed`). Then, if an API
   key is available, `npm run evals`: it must pass 100%.
7. Ask the question in the app (`npm run dev` plus the assistant on port 8000, "Try the demo", the ✨ launcher)
   in English and Portuguese, with the mock (no key) at least.
