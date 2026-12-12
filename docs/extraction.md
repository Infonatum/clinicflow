# Phase 1 — Extraction from the legacy clinic system

> Source: the existing clinic desktop app (v1.6.0), read **read-only**. No code, data, keys or files were copied.
> This document describes _what the legacy system does_ (domain model, rules, flows) so ClinicFlow can
> re-implement the relevant parts from scratch. Field names are translated to English; the original
> Portuguese identifiers are shown in `code` only where they help trace a rule back to the source.

## 1. Project map

| Aspect                     | Legacy system                                                                                                                                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product                    | Desktop app for a single **podiatry clinic**: patients (with health record), services & prices, appointment calendar, cash book (in/out per day) and daily/monthly/yearly reports. Replaced a paper notebook.                               |
| Deployment                 | Windows-only desktop app: installer (Inno Setup) → `Clinica.exe` (PyInstaller). Local web server on `127.0.0.1` + native window (PyWebView). Single machine, single clinic, no cloud.                                                       |
| Backend                    | Python 3.12, **FastAPI**, **SQLAlchemy 2**, Pydantic 2, Uvicorn.                                                                                                                                                                            |
| Database                   | **SQLite** (WAL mode), one file in the user's app-data folder. Money stored as **integer cents**.                                                                                                                                           |
| Frontend                   | **React 19 + TypeScript + Vite**, Tailwind CSS 4, lucide-react icons. No router library (state-based page switching).                                                                                                                       |
| Auth                       | Local users with login + password; role-based page permissions (profiles). Passwords never stored — a key derived from the password unwraps the database data key (envelope encryption). Lockout with growing delay after 5 wrong attempts. |
| Encryption                 | Sensitive columns encrypted at rest with AES-256-GCM (phone, birth date, email, national ID, health data, visit notes, PIX key, user login/name). Encrypted backups.                                                                        |
| i18n                       | Portuguese (default) and English: UI, server errors, suggested WhatsApp messages, message templates.                                                                                                                                        |
| Quality                    | pytest (+coverage), ruff, oxlint, tsc, vitest, Playwright (Edge) e2e; shared validation test cases (JSON) checked by both Python and TS; GitHub Actions CI.                                                                                 |
| AI harness already present | `AGENTS.md`/`CLAUDE.md`, a post-edit hook, skills (`new page`, `release`).                                                                                                                                                                  |
| Run locally                | Backend: create venv, install the hash-locked requirements, run Uvicorn on port 8000. Frontend: `npm ci && npm run dev` (Vite on 5173, proxies `/api` to the backend). Desktop: `npm run build` then run the desktop entrypoint.            |

Folder structure (top level): `backend/app` (routers, services, models, schemas, validation, crypto, i18n),
`backend/tests`, `frontend/src` (pages, components, services, i18n), `frontend/e2e`, `casos-de-teste`
(shared validation cases), `docs`, `installer`, build scripts (PowerShell).

## 2. Data model (patients and finance)

Money is always **integer cents** (exact sums). Dates are local dates (no time zone handling).

### 2.1 Patient (`pacientes`)

| Field             | Type            | Required | Validation / notes                                                                                                                                                                       |
| ----------------- | --------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| id                | int PK          | —        | auto                                                                                                                                                                                     |
| full_name         | string ≤150     | yes      | ≥2 chars after trimming/collapsing spaces; no digits; letters (incl. accented), space, apostrophe, hyphen, dot (e.g. "D'Ávila", "Ana-Clara", "Jr."). Stored in clear for search.         |
| whatsapp_phone    | string          | yes      | Brazilian phone: area code + number, 10 or 11 digits; accepts a `55` country prefix; first digit not 0; normalized to `(85) 99999-9999`. Encrypted.                                      |
| birth_date        | date            | yes      | not in the future; age ≤ 120. Encrypted.                                                                                                                                                 |
| email             | string ≤120     | no       | simple `x@y.z` pattern; stored lowercase. Encrypted.                                                                                                                                     |
| cpf (national ID) | string          | no       | 11 digits with valid check digits, not all-equal; normalized `000.000.000-00`. Printed on the attendance certificate. Encrypted.                                                         |
| health_conditions | list of strings | no       | stored as `;`-separated; de-duplicated. Fixed suggestions: Diabetes, Hypertension, Circulatory problems, Anticoagulant use, Pregnant, Pacemaker, Hepatitis/HIV, Skin disease. Encrypted. |
| allergies         | text ≤1000      | no       | Encrypted.                                                                                                                                                                               |
| medications       | text ≤1000      | no       | Encrypted.                                                                                                                                                                               |
| health_notes      | text ≤4000      | no       | Encrypted.                                                                                                                                                                               |
| active            | bool            | —        | default true. "Archive" = set false.                                                                                                                                                     |
| created_on        | date            | —        | default today.                                                                                                                                                                           |

Relationship: a patient has many **appointments** (cascade delete), which are also the patient's visit history.

### 2.2 Service (`servicos`)

id, name (≤100, unique ignoring case/accents), description (≤300), price_cents (0…1,000,000.00), duration_minutes
(5–600, default 60), active. A service used by an appointment cannot be deleted, only deactivated.

### 2.3 Appointment (`agendamentos`) — needed only because it generates cash entries

id, patient_id → patient (cascade), service_id → service (restrict), date, time `HH:MM`,
price_cents / duration_minutes / booking_fee_cents (**copied at booking time**), status, fee_paid_on (date),
fee_payment_method, notes (encrypted), created_at.
Status: `unconfirmed` → `confirmed` → `done`, or `no_show` / `cancelled`. Active statuses (`unconfirmed`, `confirmed`)
cannot overlap in time. Computed: `total_paid_cents` = sum of _income_ entries linked to the appointment;
`fee_pending` = fee > 0 and not paid.

### 2.4 Cash entry (`lancamentos`) — the single finance table

| Field          | Type                                                       | Validation / notes                                                         |
| -------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| id             | int PK                                                     |                                                                            |
| date           | date                                                       | the cash-book day the money belongs to; default today                      |
| type           | enum `income` \| `expense` (`entrada`/`saida`)             |                                                                            |
| description    | string ≤200                                                | required (trimmed)                                                         |
| category       | string ≤60                                                 | optional; free text with suggestions; empty is reported as "Uncategorized" |
| amount_cents   | int                                                        | > 0 and ≤ 100,000,000 cents                                                |
| payment_method | enum `pix` \| `card` \| `cash` (`pix`/`cartao`/`dinheiro`) | required for **both** income and expense                                   |
| appointment_id | int FK, nullable                                           | set when generated by the calendar; `ON DELETE SET NULL`                   |
| created_at     | datetime                                                   | ordering tiebreaker                                                        |

There is **no separate "payment" entity**: a payment _is_ an income entry. Patient linkage is indirect
(entry → appointment → patient); a manual entry has no patient link.

Default category suggestions (plus any category already used, per type):

- Income: Appointment, Booking fee, Product sale.
- Expense: Rent, Materials & supplies, Water/Power/Internet, Salaries, Taxes, Booking fee refund.

### 2.5 Clinic settings (singleton)

clinic_name, address, phone, city, responsible professional, professional registration number,
booking_fee_cents, PIX key (encrypted) + key type (cpf/cnpj/email/phone/random) + PIX city + PIX receiver name (encrypted),
default backup folder.

## 3. Finance business rules

### 3.1 Recording payments (Pix, card, cash)

1. **Manual entry** (Cash book tab): user picks Income ("I received") or Expense ("I paid"), amount, payment method
   (required), description (required), category (optional, suggested), date (defaults to the selected day).
   Entries can be edited and deleted. Deleting an entry generated by the calendar warns that the appointment status
   does **not** change.
2. **Booking fee** (from the calendar): when the appointment has a fee, the operator can generate a Pix code for it,
   then "confirm payment" with a method (and optional date, default today). This creates an **income** entry
   (category "Booking fee", description "Booking fee - {patient}") **on the payment date**, sets the appointment
   to `confirmed` and records fee_paid_on / method.
3. **Completing a visit**: operator enters the amount received (suggested = service price − already paid) and the
   method. If amount > 0, method is required and an **income** entry is created (category "Appointment",
   description "{service} - {patient}") **on the appointment date** (not on the day it was recorded). Status → `done`.
4. **Refunds** are recorded manually as an expense (category "Booking fee refund"). An appointment with any payment
   cannot be deleted, only cancelled.
5. **Ad-hoc Pix for a patient** ("Generate Pix"): builds a static BR Code (EMV/BACEN, CRC16) locally with
   txid `PAC{patientId}D{ddmmyy}` and a suggested WhatsApp message. **It does not create a cash entry** — there is
   no confirmation; the operator records the income manually when the money arrives.

### 3.2 Daily cash book

- Input: one date (prev/next day navigation, "Today").
- Shows: **Income** total, **Expense** total, **Day total** (= income − expense, shown red when negative);
  a table by payment method (income / expense / net for pix, card, cash); the list of entries
  (date, description, category, method, amount) ordered by date, created_at, id.
- There is **no opening balance** and no carry-over between days: the "balance" is the day's net.

### 3.3 Reports (daily, monthly, yearly) — one endpoint, `period ∈ {day, month, year}` + any date inside it

Common to all periods:

- Range: day = that date; month = 1st to last day; year = Jan 1 to Dec 31.
- Totals: income, expense, net (balance of the period).
- By payment method: income and expense per pix/card/cash (all three always present, zero-filled).
- By category: (type, category) totals, sorted by type then amount descending; empty category → "Uncategorized".

Per period:

| Period  | Breakdown rows                                                                   | Entry list                                  |
| ------- | -------------------------------------------------------------------------------- | ------------------------------------------- |
| Daily   | none                                                                             | all entries of the day                      |
| Monthly | one row **per day that has entries** (label "04/12 (Fri)"): income, expense, net | all entries of the month (with date column) |
| Yearly  | **always 12 rows**, one per month (zero-filled): income, expense, net            | none                                        |

Reports are printable (controls hidden in print) with an "Issued at" timestamp. No other filters
(no filter by patient, method or category).

### 3.4 Permissions in finance

Cash book and Reports are **admin-only**. Other profiles with the finance page only see "Generate Pix".

## 4. Screens and flows (in the order the user goes through them)

**Patients**

1. Login (language selector) → app opens on the Calendar (day view).
2. Patients menu → _Patient records_ tab: search box (instant, by name, phone, national ID or email, ≥3 digits for
   numeric search), status filter (Active / Archived / All), table (name, phone, birth date + age, email,
   created on, status). Max 500 results.
3. "New patient" → modal form (personal data + health section "stored encrypted") with field-level validation
   → on save, opens the patient profile.
4. Patient profile: header (name, archived badge, birth date + age, email, client since, number of visits and total paid),
   actions (Schedule, WhatsApp message, Generate Pix, Edit, Archive/Restore, Delete), Health card, Visit history
   (date/time, service, status, price, paid, fee paid/pending, notes).
5. Edit → same modal. Archive/Restore: any profile with record access; history kept. Delete: admin only and only if the
   patient has no appointments.
6. Patients can also be created on the fly from the Calendar.

**Finance**

1. Finance menu → tabs _Cash book_ | _Reports_ | _Generate Pix_.
2. Cash book: choose day → see 3 total cards → by-method table → entries table → "Income" / "Expense" buttons open the
   entry modal → save → totals refresh. Edit/Delete per row.
3. Reports: choose period (Daily/Monthly/Yearly) → choose day / month / year → title, totals, by-method, breakdown rows,
   by category, entries → Print.
4. Generate Pix: pick patient (search) → amount → description (preset list or "Other" + text) → QR code + copy-paste
   code + suggested message → copy / open WhatsApp.
5. Calendar-driven income: appointment → (fee Pix → confirm payment) → complete visit with amount + method.

## 5. Other features NOT in v0.1

- **Calendar / appointments**: day, week, month and list views; overlap prevention; confirm, reschedule, no-show, cancel, reopen.
- **Booking fee via Pix**: fee required before confirming an appointment.
- **Services & prices**: catalogue of services with price and duration.
- **Attendance certificate**: printable declaration with clinic, patient, national ID, date and time.
- **Messages & reminders**: reminder, birthday, "haven't returned in N days" and broadcast lists with templates.
- **WhatsApp deep links**: open a pre-filled chat, one patient at a time.
- **Users & profiles**: per-page permissions, admin/reception profiles, strong password policy, lockout.
- **Field-level encryption**: AES-GCM for sensitive columns with password-wrapped data key.
- **Backup & restore**: daily automatic encrypted backup, manual backup, restore with validation, status warnings.
- **Clinic settings**: clinic data, PIX key, fee, backup folder.
- **Birthdays of the day** on the calendar.
- **Desktop packaging**: Windows installer, single instance, local-only server protections.

## 6. Sensitive items found (existence only, no content recorded)

- No `.env`, key files, database files or backup files are tracked in the legacy repository; the real database lives
  outside the repo in the user's app-data folder (not opened).
- The legacy README documents a **default initial admin credential** that must be changed on first login.
  ClinicFlow must not reuse it.
- Local tool caches and a Python virtualenv exist in the working copy (ignored by git). Not read.
- The legacy UI is designed for real patient health data (LGPD-sensitive). ClinicFlow uses fictitious data only.

## 7. Questions (Dúvidas)

1. **Patient ↔ payment link.** In the legacy system a manual income entry has no patient. v0.1 requires "payment linked
   to a patient". Should ClinicFlow add an optional `patient_id` directly on the entry (and drop appointments)?
   _Proposed:_ yes, `patient_id` nullable on income entries.
2. **Health fields.** Keep allergies / medications / health conditions in v0.1, or drop them to keep the public demo
   free of anything that looks like health data? _Proposed:_ keep a short "notes" field and the conditions list with fake data only.
3. **National ID (CPF) and BR phone format.** The product is in English for an international audience. Keep CPF and the
   Brazilian phone mask, or use a generic phone (E.164) and optional "tax ID"? _Proposed:_ E.164 phone, no CPF.
4. **Currency.** Legacy is BRL only. Use BRL in the demo (Pix makes sense only in Brazil) or a per-clinic currency?
   _Proposed:_ per-clinic currency setting, demo in BRL.
5. **Pending payments.** "Which patients have pending payments?" needs a notion of _amount due_. Legacy derives it from
   appointment price − paid, but appointments are out of scope. _Proposed:_ a lightweight "charge" (amount due) per
   patient that a payment can settle; Stripe checkout links would create such a charge.
6. **Ad-hoc Pix.** Legacy only generates a static Pix code and never confirms it. In v0.1, should "Pix" just be a payment
   method label for manual entries (Stripe handles online payments)? _Proposed:_ yes, no Pix code generation in v0.1.
7. **Booking fee and the "Appointment" / "Booking fee" categories** depend on the calendar. Keep them only as default
   category names? _Proposed:_ yes.
8. **Day cash book has no opening balance.** Confirm that "daily balance" = income − expense of the day (no carry-over).
9. **Monthly report** lists only days with entries; yearly report always has 12 rows. Keep this asymmetry?
10. **Permissions.** Legacy restricts finance to admins. In multi-tenant v0.1, is one role per clinic (owner) enough,
    or do we need admin vs. staff? _Proposed:_ single role in v0.1.
11. **Time zone.** Legacy uses the machine's local date. In a SaaS, cash-book days should follow a per-clinic time zone
    (default America/Sao_Paulo). Confirm.

## 8. Decisions (answers from review, 2026-12-12)

| #   | Decision                                                                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Accepted: income entries get an optional `patient_id`.                                                                                                                                                                                                  |
| 2   | **No health data** in the public demo (no conditions, allergies, medications or health notes).                                                                                                                                                          |
| 3   | National ID (CPF) and the Brazilian phone mask **appear only when Portuguese is selected**; English uses an international phone format and no tax ID.                                                                                                   |
| 4   | Demo **fully in English** with a Portuguese option. **Currency follows the language** (English → USD, Portuguese → BRL).                                                                                                                                |
| 5   | Accepted: a lightweight **charge** (amount due) per patient, settled by payments; Stripe checkout links create/settle charges. **ClinicFlow has no calendar**: model only the financial and administrative side of a clinic and ignore everything else. |
| 6   | Accepted: no Pix code generation; Pix is only a payment method label; online payments go through Stripe.                                                                                                                                                |
| 7   | **Removed**: no "Appointment" / "Booking fee" categories.                                                                                                                                                                                               |
| 8   | Accepted: daily balance = income − expense of that day, no opening balance.                                                                                                                                                                             |
| 9   | Accepted: monthly report lists only days with entries; yearly report always has 12 rows.                                                                                                                                                                |
| 10  | It is a demo product: **no separate roles**; the demo account (and every account) has full permissions.                                                                                                                                                 |
| 11  | **Time zone follows the language** selected on the home screen.                                                                                                                                                                                         |
