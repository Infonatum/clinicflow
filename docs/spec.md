# ClinicFlow v0.1 — Specification

Status: **draft for approval**. No code is written until this spec is approved.
Inputs: [`docs/extraction.md`](./extraction.md) (legacy rules + review decisions, section 8) and the product brief.

## 1. Product

ClinicFlow is a web SaaS for the **financial and administrative side of a small clinic**: patients, charges,
payments (Pix, card, cash, Stripe), the daily cash book and monthly/yearly reports, plus an AI assistant that
answers questions about the clinic's finances with numbers it can prove.

- Public, usable by anyone: a **"Try the demo"** button logs into a seeded demo clinic without sign-up.
- Sign-up with email + password creates a new, empty clinic (only with `SIGNUP_ENABLED=true`; by default the public
  deployment is demo-only and the login and sign-up screens are placeholders that point to the demo).
- **No calendar, appointments, services, health records or messaging** (out of scope, see extraction §5).

### 1.1 Goals (definition of done)

1. The Vercel URL opens; "Try the demo" enters without sign-up; every v0.1 feature works on demo data.
2. A Stripe **test-mode** payment shows up in the cash book automatically (webhook).
3. The assistant answers the eval questions correctly and `npm run evals` passes.
4. English README with the live link, screenshots, architecture and "how it was built with Claude Code".

### 1.2 Non-goals

Mobile app, real patient data, invoices/tax documents, bank reconciliation, accounts payable, roles/permissions,
multi-user clinics, Pix QR code generation, data import from the legacy system.

## 2. Locale, currency and time zone

The language is chosen on the home page (and in the app header) and stored in a cookie. It drives everything:

| Language          | Locale  | Currency | Time zone           | Phone field                                 | Tax ID field                 | Payment methods offered                               |
| ----------------- | ------- | -------- | ------------------- | ------------------------------------------- | ---------------------------- | ----------------------------------------------------- |
| English (default) | `en-US` | USD      | `UTC`               | US `(212) 555-0100`, or international `+…`  | hidden                       | card, cash, check, ACH, Zelle / Venmo, HSA / FSA      |
| Português         | `pt-BR` | BRL      | `America/Sao_Paulo` | BR mask `(11) 99999-9999`, or international | CPF (optional, check digits) | cartão, dinheiro, Pix, transferência bancária, cheque |

Rules:

- Amounts are stored as **integer cents without a currency**; the display currency follows the language
  (demo data reads as dollars in English and reais in Portuguese). Stripe Checkout uses the current currency.
- "Today", the cash-book day and report periods are computed in the language's time zone.
- Payment methods (enum `payment_method`): `card` (credit/debit), `cash`, `pix`, `check`, `ach` (ACH / bank
  transfer), `zelle_venmo`, `hsa_fsa`. Each language offers its own subset (table above). Entries recorded with a
  method of the other language still count in totals, show in the by-method table and keep their method when
  edited. `pix` is never offered in English. _(Pix rule confirmed 2026-12-12; US methods added 2026-12-12.)_
- English UI terms (US private practice): Overview, Patients, Outstanding Balances, Daily Summary, Reports, Ask AI,
  Settings, in Title Case for navigation and page titles. Dates read `Dec 12, 2026`, times use a 12-hour clock.
- CPF is stored when entered in Portuguese and simply not shown in English.
- UI strings via `next-intl` with `en` and `pt-BR` message files; a CI check fails on missing keys.

## 3. Architecture

```
Browser ──► Next.js 16 (App Router, TS strict) on Vercel
              ├─ Server Components + Server Actions (patients, charges, entries, reports)
              ├─ Better Auth (email + password, demo login)        ──► Postgres (Neon) via Drizzle ORM
              ├─ /api/stripe/checkout  ─► Stripe Checkout (test)
              ├─ /api/stripe/webhook   ◄─ Stripe events ──► cash entry + charge paid
              ├─ /api/cron/reset-demo  ◄─ Vercel Cron (daily) ──► seed script
              └─ /api/assistant (proxy, rate limit, signed clinic token)
                     │
                     ▼
            Python service: FastAPI as a Vercel Python Function (/py/assistant)
              ├─ Claude (Anthropic API) with tool use + structured output
              ├─ read-only tools over Postgres (psycopg, read-only role, clinic-scoped)
              └─ pytest evals (same tools, seeded demo DB)
```

Choices:

- **Next.js 16** App Router, React 19, TypeScript `strict`, Tailwind CSS + shadcn/ui, Zod for every input.
- **Postgres on Neon** (Vercel Marketplace), **Drizzle ORM** with SQL migrations in `db/migrations`.
- **Better Auth** for email + password (Auth.js-equivalent, Drizzle adapter, DB sessions), **pinned to exactly
  `1.7.30`** (no `^`/`~`). On 2026-12-12 the npm/GitHub advisory database listed no advisory affecting 1.7.30; all 16
  known advisories were fixed in ≤1.6.13. Core email + password only: no OIDC/OAuth provider, MCP, API-key, 2FA or
  organization plugins. Version bumps only after `npm audit` is clean; Dependabot alerts enabled.
- **Stripe** test mode: Checkout Sessions + signed webhook.
- **Python 3.12 FastAPI** for the AI assistant and evals (shows Python + TypeScript together).
- Model: Claude via the Anthropic API, model id from env (`ASSISTANT_MODEL`, default `claude-opus-5-5`, with server-side refusal
  fallbacks). Figures that don't match a tool output are retried once, then shown as unverified with low confidence.
- Monorepo layout:

```
src/               Next.js app (app, components, server, lib, db schema)
assistant/         FastAPI app, tools, prompts, tests and evals (pytest)
api/index.py       Vercel Python entry point
db/migrations/     Drizzle migrations (seed in src/server/seed.ts)
mcp/               MCP server (demo DB + evals)
.claude/           settings, hooks, agents, skills
docs/              extraction.md, spec.md, decisions
```

## 4. Data model (Postgres)

Every business table has `clinic_id` (FK, not null, indexed). Money = `integer` cents (> 0 where noted).
Timestamps are `timestamptz`; business dates are `date` in the clinic's time zone.

### clinics

`id uuid PK`, `name text`, `is_demo bool`, `created_at`.

### users (Better Auth tables: user, session, account, verification)

Extra field on user: `clinic_id uuid FK`. One user ↔ one clinic in v0.1. Sign-up creates the clinic.

### patients

| Field       | Type             | Rules                                                                                                               |
| ----------- | ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| id          | uuid PK          |                                                                                                                     |
| clinic_id   | uuid FK          |                                                                                                                     |
| full_name   | text             | required, 2–150 chars, letters/space/`'`/`-`/`.`, no digits (legacy rule)                                           |
| phone       | text             | required; stored E.164; validated by locale (US 10 digits, BR 10–11 digits with area code, or international with +) |
| email       | text null        | ≤120, lowercase, simple pattern                                                                                     |
| birth_date  | date null        | not in the future, age ≤ 120                                                                                        |
| tax_id      | text null        | CPF, only collected in Portuguese; valid check digits; stored `000.000.000-00`                                      |
| notes       | text null        | ≤1000, administrative only (UI hint: "no health information")                                                       |
| archived_at | timestamptz null | archive = set; restore = null                                                                                       |
| created_at  | timestamptz      |                                                                                                                     |

Patients with charges or entries cannot be deleted, only archived (legacy rule). Patients without history can be deleted.

### charges (amount due by a patient)

| Field                      | Type                             | Rules                             |
| -------------------------- | -------------------------------- | --------------------------------- |
| id                         | uuid PK                          |                                   |
| clinic_id, patient_id      | uuid FK                          | patient must belong to the clinic |
| description                | text                             | required, ≤200                    |
| amount_cents               | int                              | > 0                               |
| due_date                   | date                             | required                          |
| status                     | enum `open`, `paid`, `cancelled` |                                   |
| paid_at                    | timestamptz null                 |                                   |
| stripe_checkout_session_id | text null unique                 | last checkout created             |
| created_at                 | timestamptz                      |                                   |

Derived: `paid_cents` = sum of income entries linked to the charge; status becomes `paid` when `paid_cents ≥ amount_cents`;
**overdue** = `open` and `due_date < today`. Partial payments allowed; a charge cannot be paid above its amount.

### cash_entries (the cash book; a payment _is_ an income entry)

| Field           | Type                                                                 | Rules                                          |
| --------------- | -------------------------------------------------------------------- | ---------------------------------------------- |
| id              | uuid PK                                                              |                                                |
| clinic_id       | uuid FK                                                              |                                                |
| date            | date                                                                 | business day (clinic time zone), default today |
| type            | enum `income`, `expense`                                             |                                                |
| description     | text                                                                 | required, ≤200                                 |
| category        | text                                                                 | ≤60, optional, suggestions below               |
| amount_cents    | int                                                                  | > 0, ≤ 100,000,000                             |
| payment_method  | enum `card`, `cash`, `pix`, `check`, `ach`, `zelle_venmo`, `hsa_fsa` | required for both types                        |
| patient_id      | uuid FK null                                                         | income only                                    |
| charge_id       | uuid FK null                                                         | income only; implies patient_id                |
| source          | enum `manual`, `stripe`                                              |                                                |
| stripe_event_id | text null unique                                                     | idempotency for webhooks                       |
| created_at      | timestamptz                                                          | ordering tiebreaker                            |

Default categories (plus categories already used by the clinic): income — _Consultation, Procedure, Product sale,
Other income_; expense — _Rent, Supplies, Utilities, Salaries, Taxes, Refund, Other expense_. Empty category is
reported as "Uncategorized".

### assistant_requests (rate limit + audit)

`id`, `clinic_id`, `user_id`, `ip_hash`, `question`, `answer_json jsonb`, `tool_calls jsonb`, `input_tokens`,
`output_tokens`, `latency_ms`, `created_at`.

## 5. Features

### F1 Landing and demo

- Landing page: 3-line pitch, screenshots, **Try the demo**, Sign up, Log in, language switcher.
- "Try the demo" signs into the shared demo user (server action, no password shown) and opens the dashboard.
- Demo banner in the app: "Demo data resets every 24 hours."
- Demo account restrictions: cannot change email/password or delete the clinic.

### F2 Accounts and tenancy

- Sign up (clinic name, email, password ≥ 8 with letters and digits — legacy strong-password rule) → empty clinic.
- Log in / log out. No roles: every user has full access to their clinic.
- **Isolation**: all queries go through a data-access layer that requires `clinicId` from the session; no
  client-supplied clinic ids. Integration tests prove clinic A cannot read or write clinic B. Postgres
  Row-Level Security is a stretch goal.

### F3 Patients

- List with instant search (name, phone digits ≥3, email, CPF in pt), filter Active / Archived / All, max 500.
- Create / edit (modal), archive / restore, delete only without history.
- Patient page: details, open balance (sum of open charges − paid), charges list, payments list, actions
  "New charge", "Record payment", "Payment link (Stripe)".

### F4 Charges and payments

- New charge: patient, description, amount, due date.
- Record payment: creates an **income** entry (method from the language's list, date, amount, optional charge). Default amount =
  remaining amount of the selected charge.
- Record expense: description, category, amount, method, date.
- Edit / delete entries (deleting a Stripe entry is allowed with a warning; it re-opens the charge).
- "Pending payments" page: open charges with patient, due date, remaining amount, overdue badge.

### F5 Daily cash book (legacy rule, extraction §3.2)

Pick a day (prev / next / today). Cards: **Income**, **Expense**, **Day total** (= income − expense, red if negative,
no opening balance). Table by payment method (income, expense, net). Entries list ordered by date, created_at, id.
Buttons "Income" and "Expense".

### F6 Reports (legacy rule, extraction §3.3)

One server function `getFinancialSummary(period: 'day' | 'month' | 'year', date)`, also exposed to the assistant:

- Range: day; first–last day of month; Jan 1–Dec 31.
- Totals (income, expense, net), by payment method (all methods zero-filled), by category (type, then amount desc).
- Monthly: one row per **day with entries**; yearly: **always 12 rows**; entries listed for day and month, not year.
- Printable view (`print:hidden` controls, "Issued at" line). Chart: monthly bars of income vs expense on the yearly report.

### F7 Stripe online payment (test mode)

1. On a charge, "Create payment link" → server creates a Stripe Checkout Session (amount = remaining, currency from
   language, `metadata: clinic_id, charge_id`) and shows/copies the URL.
2. Patient pays with a Stripe test card.
3. `checkout.session.completed` webhook: verify signature → idempotent by `stripe_event_id` → insert income entry
   (`source=stripe`, method `card`, date = today in clinic time zone, linked to patient and charge) → update charge status.
4. The cash book and the charge show it on refresh. Demo shows a "Use test card 4242 4242 4242 4242" hint.
5. Mock mode (no `STRIPE_SECRET_KEY`): the link opens `/pay/mock/<session id>`, a simulated checkout labeled as a demo.
   The session id (`cs_mock_<locale>_<amount>_<128 random bits>`) is stored on the charge like a real one; paying
   calls `recordStripePayment` with it as the idempotency key, so steps 3-4 behave the same. Rate-limited per clinic.

### F8 AI assistant — "Ask your finances"

- Input box + suggested questions (e.g. "How much did we receive this month?", "Which patients have pending payments?",
  "What was our biggest expense category last year?").
- Flow: Next.js `/api/assistant` checks session + rate limit, signs a short-lived token with `clinic_id`, today and
  locale, and calls the Python service. The service runs Claude with **tool use** over read-only tools:

| Tool                                                                      | Returns                            |
| ------------------------------------------------------------------------- | ---------------------------------- |
| `get_financial_summary(period, date)`                                     | same numbers as F6                 |
| `list_entries(start, end, type?, method?, category?, patient_id?, limit)` | entries                            |
| `list_pending_charges(overdue_only?)`                                     | open charges with remaining amount |
| `find_patients(query)`                                                    | id, name (no contact data)         |
| `get_patient_balance(patient_id)`                                         | charges, paid, remaining           |
| `today()`                                                                 | clinic's date and time zone        |

- Tools use a **read-only DB role** and always filter by the token's `clinic_id`; the model never sees or chooses it.
  No write tools exist.
- **Mock model** (no `ANTHROPIC_API_KEY`): `assistant/mock_model.py` duck-types the Messages API. It routes the
  question by keywords to one tool, the agent runs it, and the answer is composed only from the tool result, so
  figure verification, rate limits and caps still apply. Responses carry `mock: true` and the UI labels them.
- **Structured output** validated by Pydantic (server) and Zod (client):

```json
{
  "answer": "You received $12,430.00 this month.",
  "figures": [
    {
      "label": "Income this month",
      "value_cents": 1243000,
      "kind": "money",
      "source": { "tool": "get_financial_summary", "args": { "period": "month", "date": "2026-12-12" } }
    }
  ],
  "table": { "columns": ["Patient", "Remaining", "Due"], "rows": [["...", 15000, "2026-12-01"]] },
  "period": { "start": "2026-12-01", "end": "2026-12-31" },
  "confidence": "high",
  "follow_ups": ["Compare with last month"]
}
```

- Numbers in `figures` must come from tool results (the service checks each `value_cents` appears in a tool output,
  otherwise it retries once, then returns an error answer). The UI shows each figure with a "from: tool(args)" chip and
  an expandable list of tool calls.
- Answers in the selected language; money formatted by the client.
- **Rate limit**: demo — 10 questions per hour per IP and 50 per day globally per demo clinic; regular accounts —
  30 per hour. Max 6 tool calls and bounded output tokens per question.

### F8a AI monthly report (added 2026-12-13)

- A short, AI-written summary of one month per clinic: income, expenses and net, the change in income from the
  previous month, overdue charges (count and amount) and 2-5 points to act on. Shown on the Overview (latest
  report) and in Reports → AI Summary (pick a month), labeled AI-generated, with "Generate now".
- Same loop, tools and figure verification as F8 (`assistant/report.py`, `POST /api/py/report`, signed token).
  Python only reads; Next.js validates the JSON and stores it in `ai_reports` (clinic, month, language unique).
- Triggers: daily Vercel Cron `/api/cron/monthly-reports` (last month; template demo clinics every day, real clinics
  once) and "Generate now" (5 per hour per clinic plus the assistant caps). The current month is reported "to date".
- Without `ANTHROPIC_API_KEY`, `assistant/mock_report.py` writes a labeled demo report from the same tool results.
- Evals: 5 report cases in `assistant/evals/cases.yaml` (`report: previous_month`).

### F8b Collection agent — payment reminders (added 2026-12-13)

- Screen `/collections` ("Payment Reminders"), opened from the Overview's outstanding charges. "Suggest reminders"
  runs the agent (`assistant/reminders.py`, `POST /api/py/reminders`) with the assistant's token, read-only role and
  caps, restricted to `list_pending_charges` and `get_patient_balance`.
- One draft per patient with overdue charges, in the screen language. The model writes only the message; the
  patient, overdue total, charge count and oldest due date come from the tool result. Amounts in a message must be
  that patient's own figures, and links are refused (one retry, then the draft is dropped). The app checks the
  figures against the charges again and skips patients reminded in the last 7 days.
- `collection_reminders` (clinic, patient, overdue figures, agent text, final text, status draft / sent /
  dismissed, model, mock flag, who decided and when). A new run replaces the open drafts.
- Human in the loop: edit, approve and send, or dismiss each draft. No email or messaging provider: "send" records
  the decision only. Without an Anthropic key a scripted mock writes labeled demo drafts.
- Evals: cases 23-24 (`assistant/evals/test_reminders_eval.py`).

### F9 Evals

- `services/assistant/evals/cases.yaml`: ~15 questions over the demo seed with a **frozen reference date**
  (e.g. 2026-12-10), each with expected values and checks: exact cents for figures, expected tool(s) called,
  patient names in the table, schema validity, refusal for write requests ("Delete patient X" → declines).
- Expected values are computed from the seed by SQL in the test fixture (not hand-typed), so seed changes don't
  silently break evals.
- `npm run evals` (root) → runs `pytest services/assistant/evals` against a local/branch Postgres seeded in frozen mode,
  prints `passed X/15` and exits non-zero below 100% (target) — threshold configurable.
- Cheap unit tests of tools and the structured-output validator run without the LLM in CI; full LLM evals run on
  demand and in a manual GitHub Actions workflow.

## 6. Demo data and reset

- `db/seed.ts` (deterministic, faker with fixed seed): demo clinic "Infonatum Clinic", ~40 fictitious patients,
  14 months of entries (income from consultations/procedures/product sales by card/cash/check/ACH/Zelle-Venmo/HSA-FSA; monthly rent,
  utilities, salaries, supplies, taxes), ~12 open charges (some overdue), a few archived patients.
- A second demo clinic, "Clínica Infonatum" (`demo-pt@clinicflow.app`), is seeded the same way with Brazilian data:
  pt_BR names, Portuguese descriptions, BRL amounts, CPF, Brazilian phones and a card/Pix/cash/transfer/check mix.
  "Try the demo" signs into the clinic of the current language, and changing the language inside the demo moves to
  the other clinic. The evals and the MCP server use the English clinic only.
- Dates are generated **relative to today**; `SEED_REFERENCE_DATE` freezes them for evals.
- Vercel Cron calls `/api/cron/reset-demo` daily (protected by `CRON_SECRET`): deletes and recreates the demo clinic's
  rows in one transaction. Also resets the demo rate-limit counters.
- Names are generated; no data from the legacy system, ever.

## 7. Security and privacy

- Secrets only in environment variables (`DATABASE_URL`, `DATABASE_URL_READONLY`, `BETTER_AUTH_SECRET`,
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `ANTHROPIC_API_KEY`, `ASSISTANT_TOKEN_SECRET`, `CRON_SECRET`);
  `.env.example` lists names only. `.gitignore` blocks `.env*`, DB files and dumps.
- Tenant isolation tests (F2); assistant token signed (HMAC) with 60 s expiry; Python service rejects calls without it.
- Webhook signature verification and idempotency; input validation with Zod/Pydantic everywhere.
- Only fictitious data in the public version; no health fields exist in the schema.

## 7a. Dependency policy (security first)

- **Every dependency is pinned to an exact version** (npm `save-exact=true` in `.npmrc`, no `^`/`~`; Python
  `==` pins in `requirements.txt` plus a hash-locked `requirements.lock` installed with `--require-hashes`).
  Lockfiles (`package-lock.json`, `requirements.lock`) are committed and CI installs with `npm ci`.
- The chosen version is the **latest stable release** (no alpha/beta/rc/canary) that has **no known advisory**
  in the GitHub/npm/PyPI (OSV) advisory databases at the time it is added. Each version and the check date are
  recorded in `docs/dependencies.md`.
- CI fails on `npm audit --audit-level=low` and `pip-audit` findings; Dependabot (security + version updates,
  grouped weekly) opens PRs; a bump merges only with green CI and a clean audit.
- Minimal surface: prefer platform/standard APIs over extra packages; no unmaintained packages; npm
  `ignore-scripts=true` by default, enabling install scripts only for packages that need them.
- Known upcoming event: **Next.js scheduled security release on 2026-12-15** (8 high, 1 medium, 1 low) on the 16.5.x
  line ([announcement](https://nextjs.org/blog/upcoming-nextjs-security-release-december-2026)). We start on the
  current 16.5.x and **upgrade to the patched 16.5.x on Dec 15, before the public deploy**.
- GitHub repository settings: secret scanning + push protection, Dependabot alerts, CodeQL code scanning,
  branch protection on `main` (PR + green CI).

## 8. AI harness in the repository

- `CLAUDE.md`: stack, folder map, commands, conventions (English, strict TS, cents, clinic scoping), data-safety rules
  (never touch legacy data, never commit secrets), Spec-Driven workflow.
- **MCP server** `mcp/clinicflow-demo` (Python, stdio): tools `query_demo` (read-only SQL on the demo clinic,
  `SELECT` only, row limit), `financial_summary`, `run_evals` (returns pass/fail table). Registered in `.mcp.json`.
- **Hooks** (`.claude/settings.json`): `PreToolUse` on `git commit` runs `npm run lint && npm run typecheck` and the
  fast assistant tests; `PostToolUse` on edits under `db/schema` reminds to generate a migration.
- **Subagent** `.claude/agents/migration-reviewer.md`: reviews Drizzle migrations for data loss, missing `clinic_id`
  indexes/filters, and lock-heavy operations.
- **Skill** `.claude/skills/seed-data/SKILL.md`: how to extend the demo seed and regenerate eval expectations.

## 9. Screens

Landing · Log in / Sign up · Dashboard (today's cash book + month totals + pending charges count + assistant box) ·
Patients list · Patient page · Pending payments · Cash book (day) · Reports (month / year, print) · Assistant ·
Settings (clinic name, language). Responsive, keyboard accessible, light theme, teal brand colour (legacy identity, no logo reuse).

## 10. Quality

- TS: ESLint/Biome, `tsc --noEmit`, Vitest for rules (summary maths, validators incl. CPF/phone, charge status),
  Playwright smoke test (demo login → record payment → see it in cash book).
- Python: ruff, pytest (tools, schema, token).
- GitHub Actions: lint, typecheck, unit tests, i18n key check on every PR; evals workflow on demand.

## 11. Plan (applications close 2026-12-27)

| Dates     | Milestone                                                                    |
| --------- | ---------------------------------------------------------------------------- |
| Dec 13    | Scaffold monorepo, CLAUDE.md, DB schema + migrations, auth, demo login, seed |
| Dec 14–15 | Patients, charges, payments, expenses, cash book, reports                    |
| Dec 16    | Stripe Checkout + webhook                                                    |
| Dec 17–18 | Python assistant (tools, structured output, rate limit) + UI                 |
| Dec 19    | Evals + MCP server, hooks, subagent, skill                                   |
| Dec 20    | i18n polish, Playwright, deploy to Vercel, Cron                              |
| Dec 21    | README with screenshots; buffer until Dec 27; update resume/LinkedIn texts   |

## 12. What you will need to provide (later, not now)

Accounts/keys added as Vercel environment variables by you: Vercel project, Neon database (via Vercel Marketplace),
Stripe test keys + webhook secret, Anthropic API key. I will never put them in the repo or the chat.

## 13. Decisions on open points (2026-12-12)

1. Pix shown only in Portuguese — **yes**.
2. English time zone — **UTC**.
3. **Better Auth**, pinned to an exact version with no known advisories (`1.7.30`).
4. Eval pass threshold — **100%** of the cases.
