#!/usr/bin/env bash
# Offline cost SIMULATION of prompt caching and model routing (assistant/evals/simulate_cost.py).
# No API key and no model call: the mock model answers and token counts are estimates. See docs/assistant-cost.md.
# Needs DATABASE_URL, DATABASE_URL_READONLY and DEMO_USER_PASSWORD. It reseeds the demo with the evals' date, like
# scripts/evals.sh: run it on a local or CI database, never against production.
set -euo pipefail
if [ -z "${DATABASE_URL_READONLY:-}" ]; then
  echo "the cost simulation needs DATABASE_URL_READONLY (see .env.example)" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
export SEED_REFERENCE_DATE=2026-12-10
npx tsx scripts/seed.ts
PY="${PYTHON:-.venv/bin/python}"
"$PY" -m assistant.evals.simulate_cost
