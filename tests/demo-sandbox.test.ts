import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS } from "@/lib/demo";

// Integration test: needs a migrated Postgres (DATABASE_URL). Skipped when not configured.
describe.skipIf(!process.env.DATABASE_URL)("per-visitor demo sandbox", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let sandbox: typeof import("@/server/demo-sandbox");
  const created: string[] = [];
  const template = DEMO_ACCOUNTS.en.clinicId;

  async function rows(clinicId: string) {
    const n = async (
      t:
        | typeof schema.patients
        | typeof schema.charges
        | typeof schema.cashEntries
        | typeof schema.clinicDocuments
        | typeof schema.clinicDocumentChunks,
    ) => (await db.select({ n: count() }).from(t).where(eq(t.clinicId, clinicId)))[0]?.n ?? 0;
    return [
      await n(schema.patients),
      await n(schema.charges),
      await n(schema.cashEntries),
      await n(schema.clinicDocuments),
      await n(schema.clinicDocumentChunks),
    ];
  }

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    sandbox = await import("@/server/demo-sandbox");
    const [existing] = await db.select().from(schema.clinics).where(eq(schema.clinics.id, template));
    if (!existing) {
      const { seedDemo } = await import("@/server/seed");
      await seedDemo(db, { referenceDate: "2026-12-10", password: "test-only-password-1" });
    }
  }, 60_000);

  afterAll(async () => {
    for (const id of created) await sandbox.deleteSandbox(id);
  });

  it("copies the template clinic into a private clinic with its own user", async () => {
    const s = await sandbox.createSandbox("en");
    created.push(s.clinicId);
    expect(sandbox.sandboxLocaleOf(s.email)).toBe("en");
    expect(await rows(s.clinicId)).toEqual(await rows(template));
    const [clinic] = await db.select().from(schema.clinics).where(eq(schema.clinics.id, s.clinicId));
    expect(clinic?.isDemo).toBe(true);
    expect(clinic?.demoExpiresAt).toBeInstanceOf(Date);
    // Links point at the sandbox's own rows, never at the template's.
    const linked = await db
      .select({ patientId: schema.cashEntries.patientId })
      .from(schema.cashEntries)
      .where(eq(schema.cashEntries.clinicId, s.clinicId));
    for (const r of linked) if (r.patientId) expect(r.patientId.startsWith("sb-")).toBe(true);
    // Policy documents come along with their embedded chunks, linked to the sandbox's own documents.
    const chunks = await db
      .select()
      .from(schema.clinicDocumentChunks)
      .where(eq(schema.clinicDocumentChunks.clinicId, s.clinicId));
    expect(chunks.length).toBeGreaterThan(0);
    for (const c of chunks) expect(c.documentId.startsWith("sb-")).toBe(true);
  });

  it("starts the sandbox with a copy of the template's AI reports", async () => {
    const data = await import("@/server/data");
    const report = { summary: "Template report", highlights: [], figures: [], period_start: "", period_end: "" };
    await data.saveAiReport(template, {
      month: "2026-11",
      locale: "en",
      periodEnd: "2026-11-30",
      report: { ...report, confidence: "high" },
      toolCalls: [],
      model: "mock",
      mock: true,
      trigger: "cron",
      createdBy: null,
      inputTokens: null,
      outputTokens: null,
      latencyMs: null,
    });
    const s = await sandbox.createSandbox("en");
    created.push(s.clinicId);
    expect((await data.getAiReport(s.clinicId, "2026-11", "en"))?.report.summary).toBe("Template report");
    // Regenerating in the sandbox never touches the template's report.
    await data.saveAiReport(s.clinicId, {
      month: "2026-11",
      locale: "en",
      periodEnd: "2026-11-30",
      report: { ...report, summary: "Visitor", confidence: "high" },
      toolCalls: [],
      model: "mock",
      mock: true,
      trigger: "manual",
      createdBy: null,
      inputTokens: null,
      outputTokens: null,
      latencyMs: null,
    });
    expect((await data.getAiReport(template, "2026-11", "en"))?.report.summary).toBe("Template report");
  });

  it("changes in a sandbox never reach the template, and expired sandboxes are deleted with their user", async () => {
    const before = await rows(template);
    const s = await sandbox.createSandbox("en");
    await db.delete(schema.cashEntries).where(eq(schema.cashEntries.clinicId, s.clinicId));
    expect(await rows(template)).toEqual(before);

    await sandbox.deleteExpiredSandboxes(new Date(Date.now() + sandbox.SANDBOX_TTL_MS + 1000));
    expect(await db.select().from(schema.clinics).where(eq(schema.clinics.id, s.clinicId))).toHaveLength(0);
    expect(await db.select().from(schema.user).where(eq(schema.user.clinicId, s.clinicId))).toHaveLength(0);
    expect(await rows(template)).toEqual(before);
  });

  it("reserves demo addresses", () => {
    expect(sandbox.isReservedDemoEmail("visitor-en-abc@sandbox.clinicflow.app")).toBe(true);
    expect(sandbox.isReservedDemoEmail(DEMO_ACCOUNTS.pt.email)).toBe(true);
    expect(sandbox.isReservedDemoEmail("someone@example.com")).toBe(false);
    expect(sandbox.sandboxLocaleOf("someone@example.com")).toBeNull();
  });
});
