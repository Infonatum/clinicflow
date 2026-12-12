#!/usr/bin/env bash
# Seeds the demo clinic with a frozen reference date, then runs the assistant evals.
# Needs DATABASE_URL, DATABASE_URL_READONLY, DEMO_USER_PASSWORD and ANTHROPIC_API_KEY.
set -euo pipefail
if [ -z "${ANTHROPIC_API_KEY:-}" ] || [ -z "${DATABASE_URL_READONLY:-}" ]; then
  echo "evals need ANTHROPIC_API_KEY and DATABASE_URL_READONLY (see .env.example)" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
export SEED_REFERENCE_DATE=2026-12-10
npx tsx scripts/seed.ts
PY="${PYTHON:-.venv/bin/python}"
"$PY" -m pytest assistant/evals -q -p no:cacheprovider "$@"
