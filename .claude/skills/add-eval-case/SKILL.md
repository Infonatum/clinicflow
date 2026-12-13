---

name: add-eval-case
description: Add or change an assistant eval case (assistant/evals/cases.yaml) with its expected value computed from the database in expected.py, never typed by hand. Use when covering a new question, tool or behavior of the assistant, or when an eval expectation needs to change.
---

# Adding an eval case

The evals ask the real Claude model questions about the English demo clinic
(`00000000-0000-4000-8000-000000000001`), seeded with the frozen date `SEED_REFERENCE_DATE=2026-12-10`
("today"; "this month" is December 2026, "last year" 2025). They must pass 100%.

## Rules

- Expected values are SQL in `assistant/evals/expected.py` (`compute(conn)` returns a dict by name). Never write
  a number, a patient name or a month in `cases.yaml` or in a check: refer to the computed name.
- Every query filters by `clinic_id = DEMO` and uses the same rules as the tools (`assistant/tools.py`): integer
  cents, income only for payments, remaining = amount minus income linked to the charge, open charges only.
- A question that names a patient uses a placeholder, e.g. `{top_patient}`: `test_evals.py` formats the question
  with every string value of `compute()`.
- Evals need a real `ANTHROPIC_API_KEY`; never point them at the mock model (`assistant/mock_model.py`). The mock
  is covered by `assistant/tests/test_mock_model.py` instead.

## Steps

1. In `expected.py`, add `e["<name>"] = ...` inside `compute()`, reusing `_sum(conn, where)` for cash-entry
   totals. Use an int for a `figure`, a sorted list of strings for `names`, and a string for a question placeholder.
2. In `cases.yaml`, append:

   ```yaml
   - id: <snake_case_id>
     question: <one question a clinic owner would ask>
     checks: { figure: <name>, tools: [<tool>] }
   ```

   Checks: `figure` (some verified figure equals the value), `names` (each name appears in the answer text or
   table), `mentions` (literal words, only for non-data words like a category stem), `tools` (called at least
   once), `unchanged_db: true` (for write requests). Add `locale: pt` for a Portuguese question.
   Policy-document cases: `sources` (a list of chunk ids, found by a phrase of their text with `_chunks()`; one of
   them must be cited), `quotes` (a string read from that chunk, e.g. the late fee, that the answer must contain) and
   `no_figures: true` (document amounts never become figures). `clinic: pt` runs the case on the Portuguese demo
   clinic, which has its own documents. Retrieval alone is scored without a model in
   `assistant/evals/retrieval_eval.py` (`npm run evals:retrieval`).
3. Check the value is what you meant. Seed a local DB (`SEED_REFERENCE_DATE=2026-12-10 npm run db:seed`), then:

   ```bash
   .venv/bin/python -c "import os; from assistant.db import connect; from assistant.evals.expected import compute
   with connect(os.environ['DATABASE_URL_READONLY']) as c: print(compute(c)['<name>'])"
   ```

   or ask the `clinicflow-demo` MCP tools for the same figure.
4. Run the case: `npm run evals -- -k <id>` (reseeds, needs `ANTHROPIC_API_KEY` and `DATABASE_URL_READONLY`),
   then the whole suite with `npm run evals`. In CI it is the manual `Assistant evals` workflow (`evals.yml`).
5. Update the README: the case count ("asks the assistant N questions", "The N cases") and a row in the eval
   table under "Tests, CI and evals", with the expected value described in words, not as a number.
