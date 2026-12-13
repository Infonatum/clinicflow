# ClinicFlow

Finance and admin for small clinics, with an AI assistant that answers questions about the clinic's money
and shows where every number came from.

**Live demo:** _coming soon_ (one click, no sign-up: "Try the demo")

![Overview](docs/screenshots/dashboard.png)

## What it does

- **Try the demo** logs you into a fictitious clinic with two years of data. It resets every 24 hours.
- **Clinic accounts:** open email sign-up; each account gets its own clinic, fully isolated from the others.
- **Patients:** create, list, search, edit and archive (administrative data only, no health records).
- **Payments and expenses** by credit/debit card, cash, check, ACH, Zelle / Venmo or HSA / FSA (Pix in Portuguese),
  linked to a patient when needed.
- **Outstanding balances:** charges per patient that payments settle, with overdue flags.
- **Daily summary, monthly and yearly reports**, printable.
- **Stripe Checkout (test mode):** send a patient a payment link; the webhook records the payment in the
  daily summary and settles the charge.
- **Ask AI:** questions in plain language ("Which patients have outstanding balances?",
  "How did October compare with September?"). Answers are structured JSON rendered as text, figures and a
  table; each figure names the tool and arguments it came from and is checked against the tool output.
  The assistant is read-only and scoped to the logged-in clinic.
- **English by default, Portuguese optional.** Language also sets currency (USD/BRL), time zone (UTC /
  America/Sao_Paulo), phone format and the CPF tax id field.

| Daily summary                                    | Yearly report                                        | Monthly report (Portuguese)                                             |
| ------------------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------------- |
| ![Daily summary](docs/screenshots/cash-book.png) | ![Yearly report](docs/screenshots/yearly-report.png) | ![Monthly report in Portuguese](docs/screenshots/monthly-report-pt.png) |

## Architecture

```mermaid
flowchart LR
  B[Browser] --> N[Next.js 16 App Router<br/>server components + server actions]
  N -->|Better Auth session| A[(Postgres / Neon)]
  N -->|Drizzle, always filtered by clinic_id| A
  N -->|Checkout Session| S[Stripe test mode]
  S -->|signed webhook| N
  N -->|question + 60 s HMAC token<br/>clinic_id, locale, today| P[FastAPI assistant<br/>Vercel Python function]
  P -->|tool loop, JSON schema output| C[Claude API]
  P -->|read-only role, SELECT on 4 tables| A
  V[Vercel cron, daily] -->|Bearer secret| N
```

- **Tenancy.** Every query goes through one data-access layer (`src/server/data.ts`) that takes the
  clinic from the session. Integration tests prove that clinic B cannot read, edit or charge clinic A's data.
- **Money** is integer cents end to end, with database `CHECK` limits.
- **Assistant safety.** The Next.js route checks the session and the rate limit, then mints a short-lived
  token. Python verifies it and runs five tools (`get_financial_summary`, `list_entries`,
  `list_pending_charges`, `find_patients`, `get_patient_balance`) with the clinic from the token, never from
  the model. The database role can only `SELECT` from `clinics`, `patients`, `charges` and `cash_entries`, inside
  a read-only transaction with a statement timeout. Figures the model reports must match a tool output
  (or a sum or difference of two); otherwise the answer is retried once and then flagged as unverified.
- **Limits.** Demo: 10 assistant questions per IP per hour and 50 per day. Accounts: 30 per hour.
  Sign-in: 5 per minute, sign-up: 5 per hour.
- **Model.** `claude-opus-5-5` with server-side refusal fallbacks, strict tool schemas and structured outputs.

## Stack

Next.js 16 · React 19 · TypeScript (strict) · Tailwind 4 · next-intl · Drizzle ORM · Postgres (Neon) ·
Better Auth · Stripe · Python 3.12 · FastAPI · Anthropic SDK · Vitest · pytest · Biome · Ruff · Vercel.

Every dependency is pinned to an exact, current, advisory-free version: see
[docs/dependencies.md](docs/dependencies.md). CI runs `npm audit`, `pip-audit`, bandit and gitleaks in a `security` job; Dependabot is on.

## How it was built with Claude Code

The project followed a spec-driven flow, with a human review gate at each step:

1. **Extraction** ([docs/extraction.md](docs/extraction.md)): Claude Code read a legacy clinic system
   (read-only, no code or data copied) and wrote down its finance and admin model and open questions.
2. **Spec** ([docs/spec.md](docs/spec.md)): data model, screens, assistant design, security rules and
   decisions, approved before any code was written.
3. **Build** in small commits on a pull request, with tests and evals written alongside the code.

The repository carries its own AI harness, so the next Claude Code session starts with the same rules:

- [`CLAUDE.md`](CLAUDE.md): stack, commands, conventions and non-negotiable security rules.
- **MCP server** [`mcp/clinicflow_demo_server.py`](mcp/clinicflow_demo_server.py) (registered in
  `.mcp.json`): read-only tools over the demo clinic, plus `run_assistant_tests` and `run_evals`.
- **Hooks** ([`.claude/settings.json`](.claude/settings.json)): lint, typecheck, i18n check and tests run
  before every `git commit` (a failure blocks it); editing the schema triggers a reminder to generate and
  review a migration; reading or writing real `.env` files is blocked.
- **Subagent** [`migration-reviewer`](.claude/agents/migration-reviewer.md): reviews each migration for
  data loss, tenant isolation, money types and read-only-role grants.
- **Skill** [`seed-data`](.claude/skills/seed-data/SKILL.md): how to change the fictitious demo data
  without breaking the evals.

## Run locally

Requirements: Node 22.12+ (24 recommended), Python 3.12, Postgres 16+.

```bash
git clone https://github.com/Infonatum/clinicflow && cd clinicflow
npm ci
python3.12 -m venv .venv && .venv/bin/pip install --require-hashes -r requirements-dev.txt

# Database and a read-only role for the assistant
createdb clinicflow
psql clinicflow -c "CREATE ROLE clinicflow_ro LOGIN PASSWORD 'clinicflow_ro'"

cp .env.example .env.local   # fill in the values; never commit this file
READONLY_ROLE=clinicflow_ro npm run db:migrate
npm run db:seed

# Two terminals
.venv/bin/uvicorn assistant.app:app --port 8000
npm run dev                   # http://localhost:3000
```

Generate local secrets with `openssl rand -base64 32` (`BETTER_AUTH_SECRET`, `ASSISTANT_TOKEN_SECRET`,
`CRON_SECRET`, `DEMO_USER_PASSWORD`). Stripe needs a **test** key; forward webhooks with
`stripe listen --forward-to localhost:3000/api/stripe/webhook`.

## Deploy to Vercel

1. Import the repository in Vercel (framework preset: Next.js). The build runs `npm run db:migrate` before
   `next build`, so the schema is always current.
2. Add a Neon database from the project's Storage tab; it sets `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
3. Set the other variables from `.env.example` for Production (and Preview if you use it): `BETTER_AUTH_SECRET`,
   `DEMO_USER_PASSWORD`, `ASSISTANT_TOKEN_SECRET`, `CRON_SECRET`,
   `READONLY_ROLE`, `READONLY_ROLE_PASSWORD`, `STRIPE_SECRET_KEY` (test key), `STRIPE_WEBHOOK_SECRET`,
   `ANTHROPIC_API_KEY`.
4. `BETTER_AUTH_URL` is optional on Vercel: the app uses the system URL variables. Redeploy, then run the `reset-demo` cron once from Settings → Cron Jobs to create the demo clinic.
5. In Stripe (test mode), add a webhook to `https://<your-domain>/api/stripe/webhook` for
   `checkout.session.completed` and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.

## Tests and evals

```bash
npm run verify     # Biome, tsc, Vitest (incl. tenancy tests when DATABASE_URL is set), i18n check
npm run test:py    # assistant unit tests and read-only role tests
npm run evals      # assistant evals: needs ANTHROPIC_API_KEY and DATABASE_URL_READONLY
```

`npm run evals` reseeds the demo with a frozen date (2026-12-10) and asks the assistant 17 questions
(monthly totals, comparisons, pending charges, a patient's balance, out-of-scope and write requests).
Expected answers are computed from the database with SQL, never typed by hand. Each case checks the figures,
the tools used, and that the database is unchanged. The suite must pass 100%. It also runs as a manual
GitHub Actions workflow.

## Data and security

- Only fictitious data (generated with Faker). No health data. No real keys in the repository.
- Keys live only in environment variables. Stripe runs in test mode and live keys are rejected.
- Security headers (HSTS, `X-Frame-Options: DENY`, `nosniff`, referrer and permissions policies) and a
  nonce-based Content-Security-Policy (`src/proxy.ts`).
- Abuse limits for the public demo: rate limits on sign-in, sign-up, demo sign-in, password change and
  every write (`src/server/rate-limit.ts`; Better Auth does not limit server-side `auth.api` calls), row
  quotas per clinic, and daily and per-question caps on the assistant. `SIGNUP_ENABLED=false` closes sign-up.
- "Try the demo" gives each visitor a private copy of the demo clinic (`src/server/demo-sandbox.ts`),
  deleted after two hours, so no visitor can change what the next one sees.
- CI `security` job: `npm audit`, `pip-audit`, bandit and a gitleaks scan of the whole git history.
