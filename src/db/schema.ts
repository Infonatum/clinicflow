import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  vector,
} from "drizzle-orm/pg-core";
import { PAYMENT_METHODS } from "../lib/locale";
// Dimensions of every stored embedding: Voyage's voyage-4 default, and the mock embedding uses the same size.
import { EMBEDDING_DIMENSIONS } from "../lib/mock-embedding";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------- tenancy
export const clinics = pgTable(
  "clinics",
  {
    id: id(),
    name: text("name").notNull(),
    isDemo: boolean("is_demo").notNull().default(false),
    // Set only on per-visitor demo sandboxes: the cleanup deletes the clinic (and its user) after this time.
    demoExpiresAt: timestamp("demo_expires_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("clinics_demo_expires_idx").on(t.demoExpiresAt)],
);

// ---------------------------------------------------------------- Better Auth core tables
export const user = pgTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: boolean("email_verified").notNull().default(false),
    image: text("image"),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("user_clinic_idx").on(t.clinicId)],
);

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Better Auth rate limiter (database storage: works across serverless instances)
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// App-level rate limits (fixed window), shared by every serverless instance.
// Better Auth only limits requests to /api/auth/*; server actions that call auth.api are limited here.
export const appRateLimits = pgTable("app_rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: bigint("window_start", { mode: "number" }).notNull(), // epoch ms
});

// ---------------------------------------------------------------- domain
export const patients = pgTable(
  "patients",
  {
    id: id(),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    phone: text("phone").notNull(), // E.164
    email: text("email"),
    birthDate: date("birth_date"),
    taxId: text("tax_id"), // CPF, collected only in Portuguese
    notes: text("notes"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("patients_clinic_idx").on(t.clinicId), index("patients_clinic_name_idx").on(t.clinicId, t.fullName)],
);

export const chargeStatus = pgEnum("charge_status", ["open", "paid", "cancelled"]);

export const charges = pgTable(
  "charges",
  {
    id: id(),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    patientId: text("patient_id")
      .notNull()
      .references(() => patients.id),
    description: text("description").notNull(),
    amountCents: integer("amount_cents").notNull(),
    dueDate: date("due_date").notNull(),
    status: chargeStatus("status").notNull().default("open"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    stripeCheckoutSessionId: text("stripe_checkout_session_id").unique(),
    createdAt: createdAt(),
  },
  (t) => [
    index("charges_clinic_status_idx").on(t.clinicId, t.status),
    index("charges_patient_idx").on(t.patientId),
    check("charges_amount_positive", sql`${t.amountCents} > 0`),
  ],
);

export const entryType = pgEnum("entry_type", ["income", "expense"]);
export const paymentMethod = pgEnum("payment_method", PAYMENT_METHODS);
export const entrySource = pgEnum("entry_source", ["manual", "stripe"]);

export const cashEntries = pgTable(
  "cash_entries",
  {
    id: id(),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    type: entryType("type").notNull(),
    description: text("description").notNull(),
    category: text("category").notNull().default(""),
    amountCents: integer("amount_cents").notNull(),
    paymentMethod: paymentMethod("payment_method").notNull(),
    patientId: text("patient_id").references(() => patients.id),
    chargeId: text("charge_id").references(() => charges.id, { onDelete: "set null" }),
    source: entrySource("source").notNull().default("manual"),
    stripeEventId: text("stripe_event_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("entries_clinic_date_idx").on(t.clinicId, t.date),
    index("entries_charge_idx").on(t.chargeId),
    index("entries_patient_idx").on(t.patientId),
    uniqueIndex("entries_stripe_event_uq").on(t.stripeEventId),
    check("entries_amount_range", sql`${t.amountCents} > 0 AND ${t.amountCents} <= 100000000`),
    check("entries_links_income_only", sql`${t.type} = 'income' OR (${t.patientId} IS NULL AND ${t.chargeId} IS NULL)`),
  ],
);

// Prompt-cache usage and the estimated cost of one model run (assistant/pricing.py), shared by the AI tables.
const cacheUsage = () => ({
  cacheCreationInputTokens: integer("cache_creation_input_tokens"),
  cacheReadInputTokens: integer("cache_read_input_tokens"),
  // Integer micro-dollars (1/1,000,000 USD), like money elsewhere: an estimate from the price table.
  estimatedCostMicroUsd: integer("estimated_cost_micro_usd"),
});

export const assistantRequests = pgTable(
  "assistant_requests",
  {
    id: id(),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    ipHash: text("ip_hash").notNull(),
    question: text("question").notNull(),
    answer: jsonb("answer"),
    toolCalls: jsonb("tool_calls"),
    inputTokens: integer("input_tokens"), // uncached input only, as the API reports it
    outputTokens: integer("output_tokens"),
    ...cacheUsage(),
    model: text("model"), // the model that answered (the last one, if the question was escalated)
    route: text("route"), // "simple", "complex" or "escalated" (assistant/router.py); null without routing
    latencyMs: integer("latency_ms"),
    createdAt: createdAt(),
  },
  (t) => [
    index("assistant_clinic_time_idx").on(t.clinicId, t.createdAt),
    index("assistant_ip_time_idx").on(t.ipHash, t.createdAt),
  ],
);

// Monthly AI reports (assistant/report.py). Written by the Next.js server, never by the assistant's read-only role.
// One row per clinic, month and language; generating again replaces it.
export const aiReports = pgTable(
  "ai_reports",
  {
    id: id(),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    month: text("month").notNull(), // YYYY-MM
    locale: text("locale").notNull(), // en | pt
    periodEnd: date("period_end").notNull(), // last day covered (today while the month is in progress)
    report: jsonb("report").notNull(),
    toolCalls: jsonb("tool_calls").notNull(),
    model: text("model").notNull(),
    mock: boolean("mock").notNull().default(false),
    trigger: text("trigger").notNull(), // cron | manual
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    ...cacheUsage(),
    latencyMs: integer("latency_ms"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("ai_reports_clinic_month_locale_uq").on(t.clinicId, t.month, t.locale),
    check("ai_reports_month_format", sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
    check("ai_reports_locale", sql`${t.locale} IN ('en', 'pt')`),
    check("ai_reports_trigger", sql`${t.trigger} IN ('cron', 'manual')`),
  ],
);

// ---------------------------------------------------------------- collection agent
// AI-drafted payment reminders. A person edits, sends or dismisses each one; nothing is sent without that click.
// In this demo "sent" only records the decision: no email or message leaves the app.
export const reminderStatus = pgEnum("reminder_status", ["draft", "sent", "dismissed"]);

export const collectionReminders = pgTable(
  "collection_reminders",
  {
    id: id(),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    // No cascade from patients: a reminder is part of the collection history (like charges and entries).
    patientId: text("patient_id")
      .notNull()
      .references(() => patients.id),
    // Copied from the agent's tool output when drafted (and checked against the charges before saving).
    overdueCents: integer("overdue_cents").notNull(),
    chargeCount: integer("charge_count").notNull(),
    oldestDueDate: date("oldest_due_date").notNull(),
    message: text("message").notNull(), // what is (or would be) sent, after any edit
    draftMessage: text("draft_message").notNull(), // what the agent wrote, kept for review
    status: reminderStatus("status").notNull().default("draft"),
    model: text("model").notNull(),
    mock: boolean("mock").notNull().default(false),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    decidedBy: text("decided_by").references(() => user.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("reminders_clinic_status_idx").on(t.clinicId, t.status, t.createdAt),
    index("reminders_clinic_patient_idx").on(t.clinicId, t.patientId),
    check("reminders_overdue_range", sql`${t.overdueCents} > 0 AND ${t.overdueCents} <= 100000000`),
    check("reminders_charge_count_positive", sql`${t.chargeCount} > 0`),
    check("reminders_message_length", sql`char_length(${t.message}) BETWEEN 1 AND 2000`),
    check("reminders_draft_message_length", sql`char_length(${t.draftMessage}) BETWEEN 1 AND 2000`),
    check("reminders_decided", sql`(${t.status} = 'draft') = (${t.decidedAt} IS NULL)`),
  ],
);

// ---------------------------------------------------------------- policy documents (RAG)
// The clinic's own policy texts (price list, payment terms, late fees, refunds). Ask AI answers policy questions by
// retrieving chunks of them (assistant/tools.py search_clinic_docs), never by reading whole documents.
export const clinicDocuments = pgTable(
  "clinic_documents",
  {
    id: id(),
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    locale: text("locale").notNull(), // en | pt: the language the document is written in
    body: text("body").notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("clinic_documents_clinic_idx").on(t.clinicId),
    // Target of the chunks' composite foreign key, so a chunk can only belong to a document of its own clinic.
    unique("clinic_documents_id_clinic_uq").on(t.id, t.clinicId),
    check("clinic_documents_locale", sql`${t.locale} IN ('en', 'pt')`),
    check("clinic_documents_title_length", sql`char_length(${t.title}) BETWEEN 1 AND 120`),
    check("clinic_documents_body_length", sql`char_length(${t.body}) BETWEEN 1 AND 8000`),
  ],
);

// The `vector` type comes from the pgvector extension, created by the hand-written migration 0007_pgvector.sql
// (drizzle-kit does not generate CREATE EXTENSION). Keep that file if migrations are ever regenerated or squashed.

// Retrieval units: a few hundred tokens of one document, with its embedding. Rebuilt whenever the document is saved.
// `embedding_model` records which model produced the vector: a query is only compared with chunks embedded by the
// same model, because vectors from different models live in different spaces.
export const clinicDocumentChunks = pgTable(
  "clinic_document_chunks",
  {
    id: id(),
    documentId: text("document_id").notNull(),
    // Denormalized from the document so every search filters by clinic without a join, and the read-only role's
    // queries stay `WHERE clinic_id = %s` like every other tool.
    clinicId: text("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }).notNull(),
    embeddingModel: text("embedding_model").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: "clinic_document_chunks_document_fk",
      columns: [t.documentId, t.clinicId],
      foreignColumns: [clinicDocuments.id, clinicDocuments.clinicId],
    }).onDelete("cascade"),
    uniqueIndex("clinic_document_chunks_document_idx_uq").on(t.documentId, t.chunkIndex),
    // Exact search inside one clinic: a clinic has a few dozen chunks at most, so the planner can read them all.
    index("clinic_document_chunks_clinic_model_idx").on(t.clinicId, t.embeddingModel),
    // Approximate nearest-neighbour index for cosine distance (the `<=>` operator). HNSW filters by clinic only AFTER
    // finding its candidates, so with many sandboxes holding the same vectors it could return fewer rows than asked:
    // the search runs with `hnsw.iterative_scan = relaxed_order` (pgvector 0.8) so it keeps scanning until it has
    // enough rows of this clinic. With a few dozen chunks per clinic the planner usually prefers the btree above.
    index("clinic_document_chunks_embedding_hnsw").using("hnsw", t.embedding.op("vector_cosine_ops")),
    check("clinic_document_chunks_index", sql`${t.chunkIndex} >= 0`),
    check("clinic_document_chunks_content_length", sql`char_length(${t.content}) BETWEEN 1 AND 4000`),
    // A zero vector has no direction: its cosine distance is NaN.
    check("clinic_document_chunks_embedding_norm", sql`vector_norm(${t.embedding}) > 0`),
    check("clinic_document_chunks_model_length", sql`char_length(${t.embeddingModel}) BETWEEN 1 AND 60`),
  ],
);

export type Patient = typeof patients.$inferSelect;
export type Charge = typeof charges.$inferSelect;
export type CashEntry = typeof cashEntries.$inferSelect;
export type CollectionReminder = typeof collectionReminders.$inferSelect;
export type AiReportRow = typeof aiReports.$inferSelect;
export type ClinicDocument = typeof clinicDocuments.$inferSelect;
export type ClinicDocumentChunk = typeof clinicDocumentChunks.$inferSelect;
