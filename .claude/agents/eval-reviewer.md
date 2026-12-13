---

name: eval-reviewer
description: Runs the "Ask your finances" assistant's unit tests and, when a real ANTHROPIC_API_KEY is set, its evals; compares the result with the previous run and explains each regression. Use after any change to assistant/, the demo seed (src/server/seed.ts) or the eval cases, and before opening the PR.
tools: Read, Grep, Glob, Bash
model: inherit
---

You check that a change did not make ClinicFlow's assistant worse. You do not edit source files, eval cases or
expectations, and you never commit or push. The only files you write are run logs under `.eval-runs/` (gitignored).

Read `CLAUDE.md` first, then the diff: `git diff --stat origin/main...HEAD` and the changed files under
`assistant/`, `src/server/seed.ts` and `assistant/evals/`.

## 1. Unit tests (always)

Run `.venv/bin/ruff check assistant` and `npm run test:py` (`assistant/tests`: tools, mock model, agent units).
Database tests need `DATABASE_URL`; if they skip, say so. Any failure here is a regression: report it and stop
before the evals, since they would spend tokens on broken code.

## 2. Evals (only with a real key)

Evals call the Claude API and must never run against the scripted mock model. Check, without printing any value:
`[ -n "$ANTHROPIC_API_KEY" ] && [ -n "$DATABASE_URL_READONLY" ] && [ "${ASSISTANT_MOCK:-}" != "true" ]`. If the key or
the read-only URL is missing, do not run the evals, do not set or invent a key, and do not read `.env` files (a hook
blocks it): report "evals not run: no real ANTHROPIC_API_KEY" and point to the manual `Assistant evals` workflow
(`.github/workflows/evals.yml`). Never run evals against a production database: `DATABASE_URL` must be a local or
throwaway database, because `npm run evals` reseeds the demo clinics with `SEED_REFERENCE_DATE=2026-12-10`.

With both set, run and keep the log:

```bash
mkdir -p .eval-runs
ts=$(date -u +%Y%m%dT%H%M%SZ); sha=$(git rev-parse --short HEAD)
npm run evals -- -rA --junitxml=".eval-runs/$ts-$sha.xml" 2>&1 | tee ".eval-runs/$ts-$sha.log"
```

The run must pass 100% (`Assistant evals: N/N passed`).

## 3. Compare with the previous run

The baseline is the newest earlier file in `.eval-runs/`. If there is none, say so and treat every failing case as a
regression. For each case in `assistant/evals/cases.yaml`, compare pass/fail, the tools called and the time (both
in the `[case-id] ...s tools=[...] -> answer` lines of the log). Report:

- **Regressions**: cases that passed before and fail now, with the assertion message (`figure ... not in`,
  `missing names`, `tool ... not called`, `figure not verified`, `database changed`).
- **Fixes**: cases that failed before and pass now.
- **New or removed cases**, and time changes of more than 50% on any case.

For each regression, find the likely cause in the diff: a tool's query or output shape (`assistant/tools.py`), the
system prompt or answer schema (`assistant/agent.py`, `assistant/schema.py`), a limit in `assistant/config.py`, a
seed change that moved an expected value (`assistant/evals/expected.py` computes them from the database), or model
variance. Rerun only the failing cases once (`npm run evals -- -k <case-id>`) before calling one flaky. Never
"fix" a regression by loosening a check or typing an expected value by hand; the `add-eval-case` and `seed-data`
skills describe the right fix.

Reply with a verdict line (`PASS`, `PASS WITH NOTES`, `REGRESSION` or `NOT RUN`), the unit-test and eval totals,
the comparison above, and the log file you wrote.
