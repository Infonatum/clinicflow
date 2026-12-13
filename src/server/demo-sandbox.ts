import "server-only";
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { and, count, eq, gt, isNotNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { DEMO_ACCOUNTS } from "@/lib/demo";
import type { Locale } from "@/lib/locale";

/**
 * "Try the demo" gives each visitor a private copy of the demo clinic, so nobody can change or
 * deface what the next visitor sees. The shared demo clinics (seeded daily) are only templates.
 */
export const SANDBOX_TTL_MS = 2 * 60 * 60 * 1000;
export const MAX_ACTIVE_SANDBOXES = 100;
const SANDBOX_DOMAIN = "sandbox.clinicflow.app";
const EMAIL = /^visitor-(en|pt)-[a-z0-9]{16}@sandbox\.clinicflow\.app$/;

export class SandboxError extends Error {
  constructor(public readonly key: "auth.demoUnavailable" | "auth.demoBusy") {
    super(key);
  }
}

/** The language of a sandbox account, or null when the email is not one. */
export function sandboxLocaleOf(email: string | null | undefined): Locale | null {
  const m = email ? EMAIL.exec(email) : null;
  return (m?.[1] as Locale | undefined) ?? null;
}

/** True for addresses reserved for demo accounts (nobody may sign up with them). */
export function isReservedDemoEmail(email: string): boolean {
  return email.endsWith(`@${SANDBOX_DOMAIN}`) || Object.values(DEMO_ACCOUNTS).some((a) => a.email === email);
}

/** Deletes expired sandboxes. Their users, sessions and rows go with them (ON DELETE CASCADE). */
export async function deleteExpiredSandboxes(now = new Date()) {
  await db
    .delete(schema.clinics)
    .where(and(isNotNull(schema.clinics.demoExpiresAt), lt(schema.clinics.demoExpiresAt, now)));
}

export async function deleteSandbox(clinicId: string) {
  await db.delete(schema.clinics).where(and(eq(schema.clinics.id, clinicId), isNotNull(schema.clinics.demoExpiresAt)));
}

/** Creates a sandbox copied from the language's template clinic; returns credentials to sign in with. */
export async function createSandbox(locale: Locale, now = new Date()) {
  await deleteExpiredSandboxes(now);
  const template = DEMO_ACCOUNTS[locale];
  const [active] = await db.select({ n: count() }).from(schema.clinics).where(gt(schema.clinics.demoExpiresAt, now));
  if ((active?.n ?? 0) >= MAX_ACTIVE_SANDBOXES) throw new SandboxError("auth.demoBusy");

  const token = randomBytes(10).toString("hex").slice(0, 16);
  const email = `visitor-${locale}-${token}@${SANDBOX_DOMAIN}`;
  const password = randomBytes(24).toString("base64url");
  const clinicId = crypto.randomUUID();
  const userId = `sb-${token}`;
  const p = `sb-${token}:`; // prefix for the copied row ids
  const hash = await hashPassword(password);

  await db.transaction(async (tx) => {
    const [source] = await tx
      .select({ name: schema.clinics.name })
      .from(schema.clinics)
      .where(eq(schema.clinics.id, template.clinicId));
    if (!source) throw new SandboxError("auth.demoUnavailable");
    await tx.insert(schema.clinics).values({
      id: clinicId,
      name: source.name,
      isDemo: true,
      demoExpiresAt: new Date(now.getTime() + SANDBOX_TTL_MS),
    });
    await tx.insert(schema.user).values({ id: userId, name: "Demo", email, emailVerified: true, clinicId });
    await tx.insert(schema.account).values({
      id: `${userId}-account`,
      accountId: userId,
      providerId: "credential",
      userId,
      password: hash,
    });
    const from = template.clinicId;
    await tx.execute(sql`
      INSERT INTO patients (id, clinic_id, full_name, phone, email, birth_date, tax_id, notes, archived_at, created_at)
      SELECT ${p} || id, ${clinicId}, full_name, phone, email, birth_date, tax_id, notes, archived_at, created_at
      FROM patients WHERE clinic_id = ${from}`);
    await tx.execute(sql`
      INSERT INTO charges (id, clinic_id, patient_id, description, amount_cents, due_date, status, paid_at, created_at)
      SELECT ${p} || id, ${clinicId}, ${p} || patient_id, description, amount_cents, due_date, status, paid_at, created_at
      FROM charges WHERE clinic_id = ${from}`);
    await tx.execute(sql`
      INSERT INTO cash_entries (id, clinic_id, date, type, description, category, amount_cents, payment_method,
                                patient_id, charge_id, source, created_at)
      SELECT ${p} || id, ${clinicId}, date, type, description, category, amount_cents, payment_method,
             ${p} || patient_id, ${p} || charge_id, source, created_at
      FROM cash_entries WHERE clinic_id = ${from}`);
    // The template's AI reports, so the visitor sees one right away. Same rows, so the figures still match.
    await tx.execute(sql`
      INSERT INTO ai_reports (id, clinic_id, month, locale, period_end, report, tool_calls, model, mock, trigger,
                              input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens,
                              estimated_cost_micro_usd, latency_ms, created_at)
      SELECT ${p} || id, ${clinicId}, month, locale, period_end, report, tool_calls, model, mock, trigger,
             input_tokens, output_tokens, cache_creation_input_tokens, cache_read_input_tokens,
             estimated_cost_micro_usd, latency_ms, created_at
      FROM ai_reports WHERE clinic_id = ${from}`);
    // Policy documents and their chunks, embeddings included: copying the vectors needs no embedding call, and they
    // stay valid because the text is the same. Documents first, so the chunks' composite foreign key finds them.
    await tx.execute(sql`
      INSERT INTO clinic_documents (id, clinic_id, title, locale, body, created_at, updated_at)
      SELECT ${p} || id, ${clinicId}, title, locale, body, created_at, updated_at
      FROM clinic_documents WHERE clinic_id = ${from}`);
    await tx.execute(sql`
      INSERT INTO clinic_document_chunks (id, document_id, clinic_id, chunk_index, content, embedding, embedding_model,
                                          created_at)
      SELECT ${p} || id, ${p} || document_id, ${clinicId}, chunk_index, content, embedding, embedding_model, created_at
      FROM clinic_document_chunks WHERE clinic_id = ${from}`);
  });
  return { email, password, clinicId };
}
