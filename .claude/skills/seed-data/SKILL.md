---

name: seed-data
description: Change or extend ClinicFlow's fictitious demo data (src/server/seed.ts) and keep the assistant evals in step. Use when adding demo patients, entries, charges or categories, or when an eval expectation drifts after a seed change.
---

# Changing the demo seed

There are two demo clinics, both rebuilt from `src/server/seed.ts` every day by the `/api/cron/reset-demo`
cron and by `npm run db:seed`: the English "Infonatum Clinic" (id `00000000-0000-4000-8000-000000000001`,
used by the evals and the MCP server) and the Portuguese "Clínica Infonatum" (id `...0002`). Their accounts and
ids are in `src/lib/demo.ts`; what differs between them (names, descriptions, amounts, payment mix) is the
`VARIANTS` table in the seed. The English variant must keep its exact random-draw sequence: draw anything
Portuguese-only after the shared draws, and compare a hash of the English rows before and after a change.

Each template also gets the policy documents of `src/server/seed-documents.ts` (Ask AI answers policy questions
from them), chunked and embedded at seed time with the configured embedding provider (the mock without a key).
They use no random draws. Keep the same slugs in both languages, keep the prompt-injection test document last, and
when a policy eval expects a phrase, change the document and the eval case together.

## Rules

- Fictitious data only, generated with Faker using the fixed seed `20261212`. Never copy names,
  amounts or anything else from the legacy clinic system or any real source.
- No health data: no diagnoses, procedures tied to a person, or clinical notes. Patient notes stay
  administrative ("Prefers morning calls").
- Amounts are integer cents. Keep income on Monday to Saturday and the fixed expenses (salaries day 1,
  rent day 5, supplies days 8 and 22, utilities day 10, taxes day 20) so reports look realistic.
- Dates are relative to the reference day. `SEED_REFERENCE_DATE=YYYY-MM-DD` freezes them; the evals
  use `2026-12-10`.
- Keep it deterministic: add new random draws **after** the existing ones, or every later value shifts
  and the eval expectations change.

## Steps

1. Edit `src/server/seed.ts`.
2. Reseed with a frozen date: `SEED_REFERENCE_DATE=2026-12-10 npm run db:seed`.
3. Run the DB tests: `npm test` and `npm run test:py`.
4. Check the eval expectations still compute: they are SQL in `assistant/evals/expected.py`, so
   they follow the data. If you add a new kind of data the assistant should answer about, add a case
   to `assistant/evals/cases.yaml` whose `figure:` or `names:` key is computed in `expected.py`.
5. If an API key is available, run `npm run evals` (or the `run_evals` tool of the `clinicflow-demo`
   MCP server). Evals must pass 100% before merging.
6. Look at the result in the app (`npm run dev`, then "Try the demo") in English and Portuguese.
