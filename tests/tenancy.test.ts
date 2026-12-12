import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Integration test: needs a migrated Postgres (DATABASE_URL). Skipped when not configured.
const enabled = Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("tenant isolation and charge rules", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let data: typeof import("@/server/data");
  let a = "";
  let b = "";
  let patientA = "";

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    data = await import("@/server/data");
    const rows = await db
      .insert(schema.clinics)
      .values([{ name: "Test A" }, { name: "Test B" }])
      .returning();
    a = rows[0]?.id ?? "";
    b = rows[1]?.id ?? "";
    const p = await data.createPatient(a, {
      fullName: "Alice Test",
      phone: "+12125550100",
      email: null,
      birthDate: null,
      notes: null,
    });
    patientA = p?.id ?? "";
  });

  afterAll(async () => {
    for (const id of [a, b]) {
      await db.delete(schema.cashEntries).where(eq(schema.cashEntries.clinicId, id));
      await db.delete(schema.charges).where(eq(schema.charges.clinicId, id));
      await db.delete(schema.patients).where(eq(schema.patients.clinicId, id));
      await db.delete(schema.clinics).where(eq(schema.clinics.id, id));
    }
  });

  it("clinic B cannot read, edit, archive or charge clinic A's patient", async () => {
    await expect(data.getPatient(b, patientA)).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(
      data.updatePatient(b, patientA, {
        fullName: "Hacked",
        phone: "+12125550100",
        email: null,
        birthDate: null,
        notes: null,
      }),
    ).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(data.setPatientArchived(b, patientA, true)).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(
      data.createCharge(b, { patientId: patientA, description: "x", amountCents: 100, dueDate: "2026-01-01" }),
    ).rejects.toBeInstanceOf(data.NotFoundError);
    expect(await data.listPatients(b, "", "all")).toHaveLength(0);
  });

  it("payments settle charges, refuse overpay and block patient deletion", async () => {
    const charge = await data.createCharge(a, {
      patientId: patientA,
      description: "Plan",
      amountCents: 10000,
      dueDate: "2026-01-01",
    });
    const base = {
      type: "income" as const,
      date: "2026-01-02",
      description: "Pay",
      category: "",
      paymentMethod: "card" as const,
      patientId: null,
    };
    await expect(
      data.createEntry(a, { ...base, amountCents: 20000, chargeId: charge?.id ?? null }),
    ).rejects.toBeInstanceOf(data.RuleError);
    await data.createEntry(a, { ...base, amountCents: 4000, chargeId: charge?.id ?? null });
    expect((await data.getCharge(a, charge?.id ?? "")).remainingCents).toBe(6000);
    const last = await data.createEntry(a, { ...base, amountCents: 6000, chargeId: charge?.id ?? null });
    const paid = await data.getCharge(a, charge?.id ?? "");
    expect(paid.status).toBe("paid");
    expect(paid.patientId).toBe(patientA);
    // clinic B cannot delete clinic A's entry
    await expect(data.deleteEntry(b, last?.id ?? "")).rejects.toBeInstanceOf(data.NotFoundError);
    await data.deleteEntry(a, last?.id ?? "");
    expect((await data.getCharge(a, charge?.id ?? "")).status).toBe("open");
    await expect(data.deletePatient(a, patientA)).rejects.toBeInstanceOf(data.RuleError);
  });

  it("Stripe webhook payments are recorded once", async () => {
    const charge = await data.createCharge(a, {
      patientId: patientA,
      description: "Online",
      amountCents: 5000,
      dueDate: "2026-01-01",
    });
    const p = {
      eventId: `cs_test_${Date.now()}`,
      clinicId: a,
      chargeId: charge?.id ?? "",
      amountCents: 5000,
      date: "2026-01-03",
    };
    expect(await data.recordStripePayment(p)).toBe("recorded");
    expect(await data.recordStripePayment(p)).toBe("duplicate");
    expect(await data.recordStripePayment({ ...p, eventId: "cs_other", clinicId: b })).toBe("ignored");
    expect((await data.getCharge(a, charge?.id ?? "")).status).toBe("paid");
  });
});
