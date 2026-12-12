# ClinicFlow

Multi-tenant finance and admin app for small clinics, with an AI assistant ("Ask your finances").
Spec: `docs/spec.md`. Legacy-system notes: `docs/extraction.md`. Dependency record: `docs/dependencies.md`.

## Stack

- Next.js 16 App Router, React 19, strict TypeScript, Tailwind 4, next-intl (cookie `cf_locale`, no locale routes).
- Postgres with Drizzle ORM (`src/db/schema.ts`, migrations in `db/migrations`).
- Better Auth 1.7.30, email and password only, no plugins except `nextCookies`.
- Stripe Checkout in test mode only (`sk_test_`/`rk_test_` keys are enforced).
- Python 3.12 FastAPI service in `assistant/` (served at `/api/py/*`, Vercel function `api/index.py`):
  Claude tool loop with structured JSON output, read-only Postgres role.

## Commands

| Task                    | Command                                                                                        |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Dev server (Next.js)    | `npm run dev`                                                                                  |
| Assistant service (dev) | `.venv/bin/uvicorn assistant.app:app --port 8000`                                              |
| Lint / format           | `npm run lint` / `npm run format`; Python: `.venv/bin/ruff check . && .venv/bin/ruff format .` |
| Types                   | `npm run typecheck`                                                                            |
| Tests                   | `npm test` (vitest; DB tests skip without `DATABASE_URL`), `npm run test:py`                   |
| All fast checks         | `npm run verify`                                                                               |
| Migrations              | `npm run db:generate` then `npm run db:migrate`                                                |
| Demo data               | `npm run db:seed` (`SEED_REFERENCE_DATE=2026-12-10` for evals)                                 |
| Assistant evals         | `npm run evals` (needs `ANTHROPIC_API_KEY` and `DATABASE_URL_READONLY`; must pass 100%)        |

## Conventions

- Code, comments, commits and docs in English. UI text lives in `messages/en.json` and `messages/pt.json`;
  both must have the same keys (`npm run i18n:check`). Never hardcode UI strings.
- Money is integer cents everywhere. Currency, time zone, Pix, tax id (CPF) and phone format come from
  `src/lib/locale.ts`: English = USD, UTC, no Pix, no CPF; Portuguese = BRL, America/Sao_Paulo, Pix, CPF.
- Every data access goes through `src/server/data.ts` and takes `clinicId` from the session
  (`requireSession()`), never from the request body. Add a tenancy test for any new query.
- Server actions return `ActionResult` from `src/actions/result.ts` and validate input with zod
  (`src/lib/validation.ts`).
- The assistant never writes. Its tools are in `assistant/tools.py`, always filtered by the `clinic_id`
  from the signed token; the model never sees or chooses the clinic. Figures in answers must come from
  tool outputs (`agent.py` verifies them).
- No appointments or clinical data: this app models only the financial and administrative side.

## Security rules (non-negotiable)

- Never read, write or commit `.env`, `.env.local` or any real key. Only `.env.example` holds variable names.
  A hook blocks access to env files.
- Only fictitious data. Never import or copy anything from the legacy system or any real patient.
- Dependencies are pinned to exact versions (`.npmrc` has `save-exact`; Python uses `==`). Before adding or
  bumping one, check it is the latest stable release with no known advisories (`npm audit`, `pip-audit`)
  and record it in `docs/dependencies.md`.
- Stripe stays in test mode; webhooks are verified and deduplicated by event id.

## Claude Code harness in this repo

- MCP server `clinicflow-demo` (`.mcp.json`, `mcp/clinicflow_demo_server.py`): read-only demo-clinic
  tools, unit tests and evals.
- Hooks (`.claude/settings.json`): fast checks before `git commit`, a migration reminder after editing
  the schema, and a block on env files.
- Subagent `migration-reviewer`: review every new migration before committing it.
- Skill `seed-data`: how to change the demo seed without breaking the evals.
