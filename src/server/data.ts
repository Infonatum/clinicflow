import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { type MonthlyReport, type ReportTrigger, reportSchema } from "@/lib/ai-report";
import type { Period } from "@/lib/dates";
import { periodRange } from "@/lib/dates";
import { chargeState, DEFAULT_CATEGORIES, type EntryType, type PaymentMethod, summarize } from "@/lib/finance";
import type { Locale } from "@/lib/locale";
import { buildChunkRows } from "./document-chunks";
import { usesMockEmbedding } from "./embeddings";
import { consumeDocumentEmbedding } from "./rate-limit";

/**
 * Data-access layer. Every function takes the clinicId from the server-side session
 * and filters by it: callers never pass a clinic id that came from the client.
 */
const {
  patients,
  charges,
  cashEntries,
  clinics,
  aiReports,
  collectionReminders,
  clinicDocuments,
  clinicDocumentChunks,
} = schema;

export class NotFoundError extends Error {}
/**
 * Per-clinic row caps. They keep one account (or a script) from filling the shared database;
 * the demo data uses about 40 patients, 16 charges and 2,700 entries.
 */
export const QUOTAS = {
  patients: 500,
  charges: 2_000,
  entries: 6_000,
  aiReports: 240,
  reminders: 2_000,
  documents: 10,
} as const;

async function checkQuota(
  table:
    | typeof patients
    | typeof charges
    | typeof cashEntries
    | typeof aiReports
    | typeof collectionReminders
    | typeof clinicDocuments,
  clinicId: string,
  max: number,
) {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(table).where(eq(table.clinicId, clinicId));
  if ((row?.n ?? 0) >= max) throw new RuleError("errors.quota");
}

export class RuleError extends Error {
  constructor(public readonly key: string) {
    super(key);
  }
}

// ---------------------------------------------------------------- clinic
export async function getClinic(clinicId: string) {
  const c = await db.query.clinics.findFirst({ where: eq(clinics.id, clinicId) });
  if (!c) throw new NotFoundError("clinic");
  return c;
}

export async function renameClinic(clinicId: string, name: string) {
  await db.update(clinics).set({ name }).where(eq(clinics.id, clinicId));
}

// ---------------------------------------------------------------- patients
export type PatientFilter = "active" | "archived" | "all";

export async function listPatients(clinicId: string, q: string, filter: PatientFilter) {
  const term = q.trim();
  const digits = term.replace(/\D/g, "");
  const conds = [eq(patients.clinicId, clinicId)];
  if (filter === "active") conds.push(isNull(patients.archivedAt));
  if (filter === "archived") conds.push(isNotNull(patients.archivedAt));
  if (term) {
    const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const any = [ilike(patients.fullName, like), ilike(patients.email, like)];
    if (digits.length >= 3) {
      const d = `%${digits}%`;
      any.push(sql`regexp_replace(${patients.phone}, '\\D', '', 'g') LIKE ${d}`);
      any.push(sql`regexp_replace(coalesce(${patients.taxId}, ''), '\\D', '', 'g') LIKE ${d}`);
    }
    const match = or(...any);
    if (match) conds.push(match);
  }
  return db
    .select()
    .from(patients)
    .where(and(...conds))
    .orderBy(asc(sql`lower(${patients.fullName})`))
    .limit(500);
}

export async function getPatient(clinicId: string, patientId: string) {
  const p = await db.query.patients.findFirst({
    where: and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)),
  });
  if (!p) throw new NotFoundError("patient");
  return p;
}

type PatientValues = {
  fullName: string;
  phone: string;
  email: string | null;
  birthDate: string | null;
  taxId?: string | null | undefined;
  notes: string | null;
};

export async function createPatient(clinicId: string, v: PatientValues) {
  await checkQuota(patients, clinicId, QUOTAS.patients);
  const [row] = await db
    .insert(patients)
    .values({ ...v, taxId: v.taxId ?? null, clinicId })
    .returning();
  return row;
}

export async function updatePatient(clinicId: string, patientId: string, v: PatientValues) {
  const values: Partial<PatientValues> = { ...v };
  if (v.taxId === undefined) delete values.taxId; // not shown in this language: keep the stored value
  const res = await db
    .update(patients)
    .set(values)
    .where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)))
    .returning({ id: patients.id });
  if (!res.length) throw new NotFoundError("patient");
}

export async function setPatientArchived(clinicId: string, patientId: string, archived: boolean) {
  const res = await db
    .update(patients)
    .set({ archivedAt: archived ? new Date() : null })
    .where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)))
    .returning({ id: patients.id });
  if (!res.length) throw new NotFoundError("patient");
}

/** Legacy rule: a patient with history (charges or payments) is archived, never deleted. */
export async function deletePatient(clinicId: string, patientId: string) {
  await getPatient(clinicId, patientId);
  const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(charges).where(eq(charges.patientId, patientId));
  const [e] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(cashEntries)
    .where(eq(cashEntries.patientId, patientId));
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(collectionReminders)
    .where(eq(collectionReminders.patientId, patientId));
  if ((c?.n ?? 0) > 0 || (e?.n ?? 0) > 0 || (r?.n ?? 0) > 0) throw new RuleError("errors.patientHasHistory");
  await db.delete(patients).where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)));
}

// ---------------------------------------------------------------- charges
async function paidByCharge(chargeIds: string[]) {
  if (!chargeIds.length) return new Map<string, number>();
  const rows = await db
    .select({ chargeId: cashEntries.chargeId, paid: sql<number>`sum(${cashEntries.amountCents})::int` })
    .from(cashEntries)
    .where(and(inArray(cashEntries.chargeId, chargeIds), eq(cashEntries.type, "income")))
    .groupBy(cashEntries.chargeId);
  return new Map(rows.map((r) => [r.chargeId ?? "", r.paid]));
}

export type ChargeView = typeof charges.$inferSelect & {
  paidCents: number;
  remainingCents: number;
  patientName: string;
};

export async function listCharges(
  clinicId: string,
  opts: { patientId?: string; status?: "open" | "paid" | "cancelled" } = {},
): Promise<ChargeView[]> {
  const conds = [eq(charges.clinicId, clinicId)];
  if (opts.patientId) conds.push(eq(charges.patientId, opts.patientId));
  if (opts.status) conds.push(eq(charges.status, opts.status));
  const rows = await db
    .select({ charge: charges, patientName: patients.fullName })
    .from(charges)
    .innerJoin(patients, eq(patients.id, charges.patientId))
    .where(and(...conds))
    .orderBy(asc(charges.dueDate), asc(charges.createdAt));
  const paid = await paidByCharge(rows.map((r) => r.charge.id));
  return rows.map(({ charge, patientName }) => {
    const paidCents = paid.get(charge.id) ?? 0;
    return {
      ...charge,
      patientName,
      paidCents,
      remainingCents: chargeState(charge.amountCents, paidCents, charge.status).remaining,
    };
  });
}

export async function getCharge(clinicId: string, chargeId: string): Promise<ChargeView> {
  const rows = await db
    .select({ charge: charges, patientName: patients.fullName })
    .from(charges)
    .innerJoin(patients, eq(patients.id, charges.patientId))
    .where(and(eq(charges.clinicId, clinicId), eq(charges.id, chargeId)));
  const row = rows[0];
  if (!row) throw new NotFoundError("charge");
  const paidCents = (await paidByCharge([chargeId])).get(chargeId) ?? 0;
  return {
    ...row.charge,
    patientName: row.patientName,
    paidCents,
    remainingCents: chargeState(row.charge.amountCents, paidCents, row.charge.status).remaining,
  };
}

export async function createCharge(
  clinicId: string,
  v: { patientId: string; description: string; amountCents: number; dueDate: string },
) {
  const p = await getPatient(clinicId, v.patientId);
  if (p.archivedAt) throw new RuleError("errors.patientArchived");
  await checkQuota(charges, clinicId, QUOTAS.charges);
  const [row] = await db
    .insert(charges)
    .values({ ...v, clinicId })
    .returning();
  return row;
}

export async function cancelCharge(clinicId: string, chargeId: string) {
  const c = await getCharge(clinicId, chargeId);
  if (c.paidCents > 0) throw new RuleError("errors.chargeHasPayments");
  await db
    .update(charges)
    .set({ status: "cancelled" })
    .where(and(eq(charges.clinicId, clinicId), eq(charges.id, chargeId)));
}

/** Recomputes a charge's status from its linked income. Runs inside the caller's transaction. */
async function refreshCharge(tx: Pick<typeof db, "select" | "update">, chargeId: string) {
  const [c] = await tx.select().from(charges).where(eq(charges.id, chargeId));
  if (!c || c.status === "cancelled") return;
  const [p] = await tx
    .select({ paid: sql<number>`coalesce(sum(${cashEntries.amountCents}), 0)::int` })
    .from(cashEntries)
    .where(and(eq(cashEntries.chargeId, chargeId), eq(cashEntries.type, "income")));
  const state = chargeState(c.amountCents, p?.paid ?? 0, c.status);
  await tx
    .update(charges)
    .set({ status: state.status, paidAt: state.status === "paid" ? (c.paidAt ?? new Date()) : null })
    .where(eq(charges.id, chargeId));
}

// ---------------------------------------------------------------- cash entries
export type EntryValues = {
  type: EntryType;
  date: string;
  description: string;
  category: string;
  amountCents: number;
  paymentMethod: PaymentMethod;
  patientId: string | null;
  chargeId: string | null;
  source?: "manual" | "stripe";
  stripeEventId?: string | null;
};

async function checkLinks(clinicId: string, v: EntryValues, excludeEntryId?: string) {
  if (v.type === "expense") return { ...v, patientId: null, chargeId: null };
  let patientId = v.patientId;
  if (v.chargeId) {
    const c = await getCharge(clinicId, v.chargeId);
    if (c.status === "cancelled") throw new RuleError("errors.chargeCancelled");
    let remaining = c.remainingCents;
    if (excludeEntryId) {
      const [old] = await db
        .select({ amount: cashEntries.amountCents, chargeId: cashEntries.chargeId })
        .from(cashEntries)
        .where(and(eq(cashEntries.id, excludeEntryId), eq(cashEntries.clinicId, clinicId)));
      if (old?.chargeId === v.chargeId) remaining += old.amount;
    }
    if (v.amountCents > remaining) throw new RuleError("errors.overpay");
    patientId = c.patientId;
  }
  if (patientId) await getPatient(clinicId, patientId);
  return { ...v, patientId };
}

export async function createEntry(clinicId: string, v: EntryValues) {
  await checkQuota(cashEntries, clinicId, QUOTAS.entries);
  const values = await checkLinks(clinicId, v);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(cashEntries)
      .values({ ...values, clinicId })
      .returning();
    if (values.chargeId) await refreshCharge(tx, values.chargeId);
    return row;
  });
}

export async function updateEntry(clinicId: string, entryId: string, v: EntryValues) {
  const [old] = await db
    .select()
    .from(cashEntries)
    .where(and(eq(cashEntries.clinicId, clinicId), eq(cashEntries.id, entryId)));
  if (!old) throw new NotFoundError("entry");
  if (old.source === "stripe") throw new RuleError("errors.stripeEntryReadOnly");
  const values = await checkLinks(clinicId, v, entryId);
  await db.transaction(async (tx) => {
    await tx.update(cashEntries).set(values).where(eq(cashEntries.id, entryId));
    for (const id of new Set([old.chargeId, values.chargeId])) if (id) await refreshCharge(tx, id);
  });
}

export async function deleteEntry(clinicId: string, entryId: string) {
  const [old] = await db
    .select()
    .from(cashEntries)
    .where(and(eq(cashEntries.clinicId, clinicId), eq(cashEntries.id, entryId)));
  if (!old) throw new NotFoundError("entry");
  await db.transaction(async (tx) => {
    await tx.delete(cashEntries).where(eq(cashEntries.id, entryId));
    if (old.chargeId) await refreshCharge(tx, old.chargeId);
  });
}

export async function listEntries(clinicId: string, opts: { start: string; end: string; patientId?: string }) {
  const conds = [
    eq(cashEntries.clinicId, clinicId),
    gte(cashEntries.date, opts.start),
    lte(cashEntries.date, opts.end),
  ];
  if (opts.patientId) conds.push(eq(cashEntries.patientId, opts.patientId));
  return db
    .select({ entry: cashEntries, patientName: patients.fullName })
    .from(cashEntries)
    .leftJoin(patients, eq(patients.id, cashEntries.patientId))
    .where(and(...conds))
    .orderBy(asc(cashEntries.date), asc(cashEntries.createdAt), asc(cashEntries.id));
}

export async function patientPayments(clinicId: string, patientId: string) {
  return db
    .select()
    .from(cashEntries)
    .where(and(eq(cashEntries.clinicId, clinicId), eq(cashEntries.patientId, patientId)))
    .orderBy(desc(cashEntries.date), desc(cashEntries.createdAt));
}

export async function categories(clinicId: string) {
  const used = await db
    .selectDistinct({ type: cashEntries.type, category: cashEntries.category })
    .from(cashEntries)
    .where(eq(cashEntries.clinicId, clinicId));
  const out = { income: [...DEFAULT_CATEGORIES.income], expense: [...DEFAULT_CATEGORIES.expense] };
  for (const u of used) if (u.category && !out[u.type].includes(u.category)) out[u.type].push(u.category);
  return out;
}

// ---------------------------------------------------------------- reports
export async function financialSummary(clinicId: string, period: Period, ref: string) {
  const { start, end } = periodRange(period, ref);
  const rows = await listEntries(clinicId, { start, end });
  return summarize(
    period,
    ref,
    rows.map((r) => ({ ...r.entry, patientName: r.patientName })),
  );
}

// ---------------------------------------------------------------- collection reminders (AI drafts, human decides)
/** A patient who was sent a reminder this recently gets no new draft. */
export const REMINDER_COOLDOWN_DAYS = 7;

export type ReminderDraftInput = {
  patientId: string;
  overdueCents: number;
  chargeCount: number;
  oldestDueDate: string;
  message: string;
};

/** Overdue open charges grouped by patient: what a reminder may claim, computed here and not by the agent. */
export async function overdueByPatient(clinicId: string, today: string) {
  const out = new Map<string, { overdueCents: number; chargeCount: number; oldestDueDate: string }>();
  for (const c of await listCharges(clinicId, { status: "open" })) {
    if (c.dueDate >= today || c.remainingCents <= 0) continue;
    const p = out.get(c.patientId) ?? { overdueCents: 0, chargeCount: 0, oldestDueDate: c.dueDate };
    p.overdueCents += c.remainingCents;
    p.chargeCount += 1;
    if (c.dueDate < p.oldestDueDate) p.oldestDueDate = c.dueDate;
    out.set(c.patientId, p);
  }
  return out;
}

export async function listReminders(clinicId: string) {
  const rows = await db
    .select({ reminder: collectionReminders, patientName: patients.fullName })
    .from(collectionReminders)
    .innerJoin(patients, eq(patients.id, collectionReminders.patientId))
    .where(eq(collectionReminders.clinicId, clinicId))
    .orderBy(desc(collectionReminders.createdAt), desc(collectionReminders.overdueCents))
    .limit(200);
  const all = rows.map(({ reminder, patientName }) => ({ ...reminder, patientName }));
  return {
    drafts: all.filter((r) => r.status === "draft").sort((a, b) => b.overdueCents - a.overdueCents),
    history: all
      .filter((r) => r.status !== "draft")
      .sort((a, b) => (b.decidedAt?.getTime() ?? 0) - (a.decidedAt?.getTime() ?? 0))
      .slice(0, 30),
  };
}

/**
 * Replaces the clinic's open drafts with a new run of the collection agent. A draft is kept only when its
 * patient belongs to this clinic and its figures match the overdue charges right now (the agent read them
 * through the read-only role a moment ago), and the patient was not sent a reminder in the cooldown window.
 */
export async function saveReminderDrafts(
  clinicId: string,
  userId: string,
  today: string,
  drafts: ReminderDraftInput[],
  meta: { model: string; mock: boolean },
  now = new Date(),
) {
  const overdue = await overdueByPatient(clinicId, today);
  const since = new Date(now.getTime() - REMINDER_COOLDOWN_DAYS * 86_400_000);
  const recent = await db
    .selectDistinct({ patientId: collectionReminders.patientId })
    .from(collectionReminders)
    .where(
      and(
        eq(collectionReminders.clinicId, clinicId),
        eq(collectionReminders.status, "sent"),
        gte(collectionReminders.decidedAt, since),
      ),
    );
  const recentIds = new Set(recent.map((r) => r.patientId));
  const seen = new Set<string>();
  const keep: ReminderDraftInput[] = [];
  let rejected = 0;
  let skippedRecent = 0;
  for (const d of drafts) {
    const o = overdue.get(d.patientId);
    const matches =
      o && o.overdueCents === d.overdueCents && o.chargeCount === d.chargeCount && o.oldestDueDate === d.oldestDueDate;
    if (!matches || seen.has(d.patientId)) rejected++;
    else if (recentIds.has(d.patientId)) skippedRecent++;
    else {
      seen.add(d.patientId);
      keep.push(d);
    }
  }
  if (keep.length) await checkQuota(collectionReminders, clinicId, QUOTAS.reminders);
  await db.transaction(async (tx) => {
    await tx
      .delete(collectionReminders)
      .where(and(eq(collectionReminders.clinicId, clinicId), eq(collectionReminders.status, "draft")));
    if (keep.length)
      await tx.insert(collectionReminders).values(
        keep.map((d) => ({
          ...d,
          clinicId,
          draftMessage: d.message,
          model: meta.model.slice(0, 80),
          mock: meta.mock,
          createdBy: userId || null,
        })),
      );
  });
  return { saved: keep.length, rejected, skippedRecent };
}

export async function editReminder(clinicId: string, reminderId: string, message: string) {
  const res = await db
    .update(collectionReminders)
    .set({ message })
    .where(
      and(
        eq(collectionReminders.clinicId, clinicId),
        eq(collectionReminders.id, reminderId),
        eq(collectionReminders.status, "draft"),
      ),
    )
    .returning({ id: collectionReminders.id });
  if (!res.length) throw new NotFoundError("reminder");
}

/**
 * The person's decision on a draft. "sent" records the approval and the final text; this app has no
 * email or messaging provider, so nothing leaves it. Only drafts can be decided, once.
 */
export async function decideReminder(
  clinicId: string,
  userId: string,
  reminderId: string,
  decision: "sent" | "dismissed",
  message?: string,
) {
  const res = await db
    .update(collectionReminders)
    .set({ status: decision, decidedBy: userId || null, decidedAt: new Date(), ...(message ? { message } : {}) })
    .where(
      and(
        eq(collectionReminders.clinicId, clinicId),
        eq(collectionReminders.id, reminderId),
        eq(collectionReminders.status, "draft"),
      ),
    )
    .returning({ id: collectionReminders.id });
  if (!res.length) throw new NotFoundError("reminder");
}

// ---------------------------------------------------------------- Stripe
/**
 * Public checkout page lookup (mock mode). Like a Stripe Checkout URL, the session id is the only
 * credential: it is 128 random bits stored on exactly one charge, so it resolves to that charge alone.
 * Returns only what a payer sees on a checkout page (no patient data).
 */
export async function getChargeByCheckoutSession(sessionId: string) {
  const rows = await db
    .select({
      clinicId: charges.clinicId,
      chargeId: charges.id,
      clinicName: clinics.name,
      description: charges.description,
      status: charges.status,
    })
    .from(charges)
    .innerJoin(clinics, eq(clinics.id, charges.clinicId))
    .where(eq(charges.stripeCheckoutSessionId, sessionId));
  return rows[0] ?? null;
}

/** Idempotent: a webhook event is recorded at most once (unique stripe_event_id). */
export async function recordStripePayment(p: {
  eventId: string;
  clinicId: string;
  chargeId: string;
  amountCents: number;
  date: string;
}): Promise<"recorded" | "duplicate" | "ignored"> {
  const charge = await getCharge(p.clinicId, p.chargeId).catch(() => null);
  if (!charge || p.amountCents <= 0) return "ignored";
  const linkCharge = charge.status === "open" && p.amountCents <= charge.remainingCents;
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(cashEntries)
      .values({
        clinicId: p.clinicId,
        date: p.date,
        type: "income",
        description: charge.description,
        category: "Online payment",
        amountCents: p.amountCents,
        paymentMethod: "card",
        patientId: charge.patientId,
        chargeId: linkCharge ? charge.id : null,
        source: "stripe",
        stripeEventId: p.eventId,
      })
      .onConflictDoNothing({ target: cashEntries.stripeEventId })
      .returning({ id: cashEntries.id });
    if (!inserted.length) return "duplicate";
    if (linkCharge) await refreshCharge(tx, charge.id);
    return "recorded";
  });
}

// ---------------------------------------------------------------- AI monthly reports
export type AiReportValues = {
  month: string;
  locale: Locale;
  periodEnd: string;
  report: MonthlyReport;
  toolCalls: unknown;
  model: string;
  mock: boolean;
  trigger: ReportTrigger;
  createdBy: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheCreationInputTokens?: number | null;
  cacheReadInputTokens?: number | null;
  estimatedCostMicroUsd?: number | null;
  latencyMs: number | null;
};

/** Saves the report for (clinic, month, language), replacing an earlier one. New rows count against the quota. */
export async function saveAiReport(clinicId: string, v: AiReportValues) {
  const existing = await getAiReport(clinicId, v.month, v.locale);
  if (!existing) await checkQuota(aiReports, clinicId, QUOTAS.aiReports);
  const { month, locale, ...rest } = v;
  const [row] = await db
    .insert(aiReports)
    .values({ ...v, clinicId })
    .onConflictDoUpdate({
      target: [aiReports.clinicId, aiReports.month, aiReports.locale],
      set: { ...rest, createdAt: new Date() },
    })
    .returning();
  return row;
}

function parsed(row: typeof aiReports.$inferSelect) {
  const report = reportSchema.safeParse(row.report);
  return report.success ? { ...row, report: report.data } : null;
}

export async function getAiReport(clinicId: string, month: string, locale: Locale) {
  const row = await db.query.aiReports.findFirst({
    where: and(eq(aiReports.clinicId, clinicId), eq(aiReports.month, month), eq(aiReports.locale, locale)),
  });
  return row ? parsed(row) : null;
}

/** The clinic's most recent report in this language (newest month first). */
export async function latestAiReport(clinicId: string, locale: Locale) {
  const row = await db.query.aiReports.findFirst({
    where: and(eq(aiReports.clinicId, clinicId), eq(aiReports.locale, locale)),
    orderBy: [desc(aiReports.month)],
  });
  return row ? parsed(row) : null;
}

/** Months that have a report in this language, newest first. */
export async function listAiReportMonths(clinicId: string, locale: Locale) {
  const rows = await db
    .select({ month: aiReports.month })
    .from(aiReports)
    .where(and(eq(aiReports.clinicId, clinicId), eq(aiReports.locale, locale)))
    .orderBy(desc(aiReports.month))
    .limit(24);
  return rows.map((r) => r.month);
}

// ---------------------------------------------------------------- policy documents (RAG)
export type DocumentValues = { title: string; locale: Locale; body: string };

export async function listClinicDocuments(clinicId: string) {
  return db
    .select({
      id: clinicDocuments.id,
      title: clinicDocuments.title,
      locale: clinicDocuments.locale,
      updatedAt: clinicDocuments.updatedAt,
      chunks: sql<number>`count(${clinicDocumentChunks.id})::int`,
    })
    .from(clinicDocuments)
    .leftJoin(
      clinicDocumentChunks,
      and(eq(clinicDocumentChunks.documentId, clinicDocuments.id), eq(clinicDocumentChunks.clinicId, clinicId)),
    )
    .where(eq(clinicDocuments.clinicId, clinicId))
    .groupBy(clinicDocuments.id)
    .orderBy(asc(clinicDocuments.title));
}

export async function getClinicDocument(clinicId: string, documentId: string) {
  const doc = await db.query.clinicDocuments.findFirst({
    where: and(eq(clinicDocuments.clinicId, clinicId), eq(clinicDocuments.id, documentId)),
  });
  if (!doc) throw new NotFoundError("document");
  return doc;
}

/**
 * Creates (no documentId) or replaces a policy document and rebuilds its chunks. The chunks are embedded before the
 * transaction (a provider call can take a moment), then the document and all its chunks change together, so a search
 * never sees a document with half of its old chunks or none.
 */
export async function saveClinicDocument(clinicId: string, v: DocumentValues, documentId?: string) {
  const current = documentId ? await getClinicDocument(clinicId, documentId) : null;
  if (!current) await checkQuota(clinicDocuments, clinicId, QUOTAS.documents);
  const id = documentId ?? crypto.randomUUID();
  // Same title and text: the chunks and their embeddings are still right, so only the language changes.
  if (current && current.title === v.title && current.body === v.body) {
    await db
      .update(clinicDocuments)
      .set({ locale: v.locale, updatedAt: new Date() })
      .where(and(eq(clinicDocuments.clinicId, clinicId), eq(clinicDocuments.id, id)));
    return { id, chunks: null };
  }
  // A real provider is a paid call: capped per clinic and per day (the mock is free).
  if (!usesMockEmbedding() && !(await consumeDocumentEmbedding(clinicId))) throw new RuleError("errors.embeddingLimit");
  let rows: Awaited<ReturnType<typeof buildChunkRows>>;
  try {
    rows = await buildChunkRows({ id, clinicId, title: v.title, body: v.body });
  } catch (e) {
    // A provider outage or a missing key must not leave a half-saved document: nothing has been written yet.
    console.error("policy document embedding failed", e instanceof Error ? e.message : e);
    throw new RuleError("errors.embedding");
  }
  return db.transaction(async (tx) => {
    if (current) {
      const updated = await tx
        .update(clinicDocuments)
        .set({ ...v, updatedAt: new Date() })
        .where(and(eq(clinicDocuments.clinicId, clinicId), eq(clinicDocuments.id, id)))
        .returning({ id: clinicDocuments.id });
      if (updated.length === 0) throw new NotFoundError("document"); // deleted meanwhile
      await tx
        .delete(clinicDocumentChunks)
        .where(and(eq(clinicDocumentChunks.clinicId, clinicId), eq(clinicDocumentChunks.documentId, id)));
    } else {
      await tx.insert(clinicDocuments).values({ ...v, id, clinicId });
    }
    if (rows.length) await tx.insert(clinicDocumentChunks).values(rows);
    return { id, chunks: rows.length };
  });
}

/** Deletes a policy document; its chunks go with it (foreign key cascade). */
export async function deleteClinicDocument(clinicId: string, documentId: string) {
  await getClinicDocument(clinicId, documentId);
  await db
    .delete(clinicDocuments)
    .where(and(eq(clinicDocuments.clinicId, clinicId), eq(clinicDocuments.id, documentId)));
}
