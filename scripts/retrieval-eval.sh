#!/usr/bin/env bash
# Offline retrieval eval of search_clinic_docs (assistant/evals/retrieval_eval.py): no model call, no API key.
# Without VOYAGE_API_KEY it scores the mock embedding (demo retrieval) on the fictitious policy documents.
# Needs DATABASE_URL, DATABASE_URL_READONLY and DEMO_USER_PASSWORD. It reseeds the demo with the evals' date, like
# scripts/evals.sh: run it on a local or CI database, never against production.
set -euo pipefail
if [ -z "${DATABASE_URL_READONLY:-}" ]; then
  echo "the retrieval eval needs DATABASE_URL_READONLY (see .env.example)" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
export SEED_REFERENCE_DATE=2026-12-10
npx tsx scripts/seed.ts
PY="${PYTHON:-.venv/bin/python}"
"$PY" -m assistant.evals.retrieval_eval
