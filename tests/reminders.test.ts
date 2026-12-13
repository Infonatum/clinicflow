import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reminderAgentResponseSchema } from "@/lib/reminders-schema";
import { reminderInput } from "@/lib/validation";

describe("collection agent response and input validation", () => {
  const draft = {
    patient_id: "p1",
    patient_name: "Ana",
    overdue_cents: 5000,
    charge_count: 1,
    oldest_due_date: "2026-11-01",
    message: "Hi Ana, $50.00 is overdue.",
  };
  const base = { summary: "s", drafts: [draft], dropped: 0, tool_calls: [], model: "mock", mock: true };

  it("accepts the service's shape and rejects bad figures", () => {
    expect(reminderAgentResponseSchema.safeParse(base).success).toBe(true);
    const bad = (d: object) => reminderAgentResponseSchema.safeParse({ ...base, drafts: [{ ...draft, ...d }] }).success;
    expect(bad({ overdue_cents: 0 })).toBe(false);
    expect(bad({ overdue_cents: 1.5 })).toBe(false);
    expect(bad({ oldest_due_date: "soon" })).toBe(false);
    expect(bad({ message: "x".repeat(1001) })).toBe(false);
  });

  it("limits what a person can save", () => {
    expect(reminderInput.safeParse({ id: "r1", message: "  Hello  " }).data?.message).toBe("Hello");
    expect(reminderInput.safeParse({ id: "r1", message: "   " }).error?.issues[0]?.message).toBe("errors.required");
    expect(reminderInput.safeParse({ id: "r1", message: "x".repeat(1001) }).error?.issues[0]?.message).toBe(
      "errors.tooLong",
    );
  });
});

describe.skipIf(!process.env.DATABASE_URL)("collection reminders (database)", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let data: typeof import("@/server/data");
  let clinic = "";
  let patient = "";
  const today = "2026-06-10";
  const meta = { model: "mock", mock: true };

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    data = await import("@/server/data");
    const [c] = await db.insert(schema.clinics).values({ name: "Reminders" }).returning();
    clinic = c?.id ?? "";
    const p = await data.createPatient(clinic, {
      fullName: "Rita Test",
      phone: "+12125550100",
      email: null,
      birthDate: null,
      notes: null,
    });
    patient = p?.id ?? "";
    await data.createCharge(clinic, { patientId: patient, description: "A", amountCents: 4000, dueDate: "2026-05-01" });
    await data.createCharge(clinic, { patientId: patient, description: "B", amountCents: 2500, dueDate: "2026-06-01" });
    await data.createCharge(clinic, { patientId: patient, description: "C", amountCents: 9900, dueDate: "2026-07-01" });
  });

  afterAll(async () => {
    await db.delete(schema.clinics).where(eq(schema.clinics.id, clinic)); // cascades to every row
  });

  const draft = (o: object = {}) => ({
    patientId: patient,
    overdueCents: 6500,
    chargeCount: 2,
    oldestDueDate: "2026-05-01",
    message: "Hi Rita, $65.00 is overdue.",
    ...o,
  });

  it("computes overdue totals from the charges, not from the agent", async () => {
    expect((await data.overdueByPatient(clinic, today)).get(patient)).toEqual({
      overdueCents: 6500,
      chargeCount: 2,
      oldestDueDate: "2026-05-01",
    });
  });

  it("keeps only drafts whose figures match the charges and replaces older drafts", async () => {
    expect(await data.saveReminderDrafts(clinic, "", today, [draft({ overdueCents: 9999 })], meta)).toMatchObject({
      saved: 0,
      rejected: 1,
    });
    expect(await data.saveReminderDrafts(clinic, "", today, [draft(), draft()], meta)).toMatchObject({
      saved: 1,
      rejected: 1,
    });
    await data.saveReminderDrafts(clinic, "", today, [draft({ message: "Second run, $65.00." })], meta);
    const { drafts } = await data.listReminders(clinic);
    expect(drafts.map((d) => d.message)).toEqual(["Second run, $65.00."]);
  });

  it("records edits and a single decision, then skips the patient during the cooldown", async () => {
    const id = (await data.listReminders(clinic)).drafts[0]?.id ?? "";
    await data.editReminder(clinic, id, "Edited text");
    await data.decideReminder(clinic, "", id, "sent", "Final text");
    await expect(data.decideReminder(clinic, "", id, "dismissed")).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(data.editReminder(clinic, id, "Late edit")).rejects.toBeInstanceOf(data.NotFoundError);

    const { drafts, history } = await data.listReminders(clinic);
    expect(drafts).toHaveLength(0);
    expect(history[0]).toMatchObject({ status: "sent", message: "Final text", draftMessage: "Second run, $65.00." });
    expect(history[0]?.decidedAt).toBeInstanceOf(Date);

    expect(await data.saveReminderDrafts(clinic, "", today, [draft()], meta)).toMatchObject({
      saved: 0,
      skippedRecent: 1,
    });
    const later = new Date(Date.now() + (data.REMINDER_COOLDOWN_DAYS + 1) * 86_400_000);
    expect(await data.saveReminderDrafts(clinic, "", today, [draft()], meta, later)).toMatchObject({ saved: 1 });
  });

  it("a patient with reminders cannot be deleted", async () => {
    await expect(data.deletePatient(clinic, patient)).rejects.toBeInstanceOf(data.RuleError);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("collection agent caps", () => {
  it("caps agent runs per clinic before the assistant caps", async () => {
    const { consumeReminderRun, LIMITS } = await import("@/server/rate-limit");
    const clinicId = crypto.randomUUID();
    const results = [];
    for (let i = 0; i <= LIMITS.reminderRunsPerClinic.max; i++)
      results.push(await consumeReminderRun({ clinicId, isDemo: false, ip: "203.0.113.9" }));
    expect(results.slice(0, -1).every((r) => r.ok)).toBe(true);
    expect(results.at(-1)?.ok).toBe(false);
  });
});
