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
      await db.delete(schema.collectionReminders).where(eq(schema.collectionReminders.clinicId, id));
      await db.delete(schema.clinicDocuments).where(eq(schema.clinicDocuments.clinicId, id));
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

  it("clinic B cannot read, list, edit or delete clinic A's policy documents", async () => {
    const doc = { title: "Late fees", locale: "en" as const, body: "A late fee of $25 applies after 30 days." };
    const { id, chunks } = await data.saveClinicDocument(a, doc);
    expect(chunks).toBe(1);
    await expect(data.getClinicDocument(b, id)).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(data.saveClinicDocument(b, { ...doc, title: "Hacked" }, id)).rejects.toBeInstanceOf(
      data.NotFoundError,
    );
    await expect(data.deleteClinicDocument(b, id)).rejects.toBeInstanceOf(data.NotFoundError);
    expect(await data.listClinicDocuments(b)).toHaveLength(0);
    expect(await data.listClinicDocuments(a)).toMatchObject([{ id, title: "Late fees", chunks: 1 }]);
    // Every chunk carries its document's clinic; the composite foreign key refuses any other clinic.
    const rows = await db
      .select()
      .from(schema.clinicDocumentChunks)
      .where(eq(schema.clinicDocumentChunks.documentId, id));
    expect(rows.map((r) => r.clinicId)).toEqual([a]);
    await expect(
      db.insert(schema.clinicDocumentChunks).values({ ...rows[0], id: undefined, chunkIndex: 9, clinicId: b } as never),
    ).rejects.toThrow();
  });

  it("saving a document again replaces its chunks; deleting it removes them", async () => {
    const doc = { title: "Refunds", locale: "en" as const, body: "Refunds within 14 days.\n\nNo refunds after." };
    const { id } = await data.saveClinicDocument(a, doc);
    const count = async () =>
      (await db.select().from(schema.clinicDocumentChunks).where(eq(schema.clinicDocumentChunks.documentId, id)))
        .length;
    expect(await count()).toBe(1);
    await data.saveClinicDocument(a, { ...doc, body: "x ".repeat(1500) }, id);
    expect(await count()).toBeGreaterThan(1);
    expect((await data.getClinicDocument(a, id)).body).toContain("x x");
    await data.deleteClinicDocument(a, id);
    expect(await count()).toBe(0);
  });

  it("a failed embedding saves nothing and keeps the old text and chunks", async () => {
    const doc = { title: "Deposits", locale: "en" as const, body: "A deposit is required for packages." };
    const { id } = await data.saveClinicDocument(a, doc);
    const before = await db
      .select()
      .from(schema.clinicDocumentChunks)
      .where(eq(schema.clinicDocumentChunks.documentId, id));
    const saved = process.env.EMBEDDING_PROVIDER;
    process.env.EMBEDDING_PROVIDER = "voyage"; // no VOYAGE_API_KEY in tests: the embedder refuses
    try {
      await expect(data.saveClinicDocument(a, { ...doc, body: "Changed." }, id)).rejects.toMatchObject({
        key: "errors.embedding",
      });
      await expect(data.saveClinicDocument(a, { ...doc, title: "New one" })).rejects.toMatchObject({
        key: "errors.embedding",
      });
    } finally {
      if (saved === undefined) delete process.env.EMBEDDING_PROVIDER;
      else process.env.EMBEDDING_PROVIDER = saved;
    }
    expect((await data.getClinicDocument(a, id)).body).toBe(doc.body);
    expect(
      await db.select().from(schema.clinicDocumentChunks).where(eq(schema.clinicDocumentChunks.documentId, id)),
    ).toEqual(before);
    expect((await data.listClinicDocuments(a)).map((d) => d.title)).not.toContain("New one");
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

  it("a simulated checkout id resolves only to its own charge", async () => {
    const { newMockSessionId } = await import("@/lib/mock-checkout");
    const charge = await data.createCharge(a, {
      patientId: patientA,
      description: "Mock online",
      amountCents: 4200,
      dueDate: "2026-01-01",
    });
    const sessionId = newMockSessionId("en", 4200);
    await db
      .update(schema.charges)
      .set({ stripeCheckoutSessionId: sessionId })
      .where(eq(schema.charges.id, charge?.id ?? ""));
    const found = await data.getChargeByCheckoutSession(sessionId);
    expect(found).toMatchObject({ clinicId: a, chargeId: charge?.id, status: "open" });
    expect(found).not.toHaveProperty("patientName");
    expect(await data.getChargeByCheckoutSession(newMockSessionId("en", 4200))).toBeNull();
    // Paying it goes through the webhook path: recorded once, charge settled, only in clinic A.
    const p = { eventId: sessionId, clinicId: a, chargeId: charge?.id ?? "", amountCents: 4200, date: "2026-01-03" };
    expect(await data.recordStripePayment({ ...p, clinicId: b })).toBe("ignored");
    expect(await data.recordStripePayment(p)).toBe("recorded");
    expect(await data.recordStripePayment(p)).toBe("duplicate");
    expect((await data.getCharge(a, charge?.id ?? "")).status).toBe("paid");
  });

  it("clinic B cannot see, change, cancel or link clinic A's charges and entries", async () => {
    const charge = await data.createCharge(a, {
      patientId: patientA,
      description: "Isolation",
      amountCents: 3000,
      dueDate: "2026-02-01",
    });
    const chargeId = charge?.id ?? "";
    const entry = await data.createEntry(a, {
      type: "expense",
      date: "2026-02-02",
      description: "Rent",
      category: "Isolation-only",
      amountCents: 1000,
      paymentMethod: "card",
      patientId: null,
      chargeId: null,
    });
    const entryId = entry?.id ?? "";

    await expect(data.getCharge(b, chargeId)).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(data.cancelCharge(b, chargeId)).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(
      data.updateEntry(b, entryId, {
        type: "expense",
        date: "2026-02-02",
        description: "Hacked",
        category: "",
        amountCents: 1,
        paymentMethod: "card",
        patientId: null,
        chargeId: null,
      }),
    ).rejects.toBeInstanceOf(data.NotFoundError);
    // B cannot attach its own payment to A's charge or patient.
    const income = {
      type: "income" as const,
      date: "2026-02-03",
      description: "Pay",
      category: "",
      amountCents: 100,
      paymentMethod: "card" as const,
    };
    await expect(data.createEntry(b, { ...income, patientId: null, chargeId })).rejects.toBeTruthy();
    await expect(data.createEntry(b, { ...income, patientId: patientA, chargeId: null })).rejects.toBeTruthy();

    expect(await data.listCharges(b)).toHaveLength(0);
    expect(await data.listEntries(b, { start: "2026-01-01", end: "2026-12-31" })).toHaveLength(0);
    expect(await data.patientPayments(b, patientA).catch(() => [])).toHaveLength(0);
    const summary = await data.financialSummary(b, "year", "2026-06-01");
    expect(JSON.stringify(summary)).not.toContain("Rent");
    expect((await data.categories(b)).expense).not.toContain("Isolation-only");
    expect((await data.categories(a)).expense).toContain("Isolation-only");

    // A still sees its own rows, unchanged.
    expect((await data.getCharge(a, chargeId)).status).toBe("open");
    expect((await data.listEntries(a, { start: "2026-02-02", end: "2026-02-02" }))[0]?.entry.description).toBe("Rent");
  });

  it("clinic B cannot draft for, list, edit, send or dismiss clinic A's reminders", async () => {
    await data.createCharge(a, {
      patientId: patientA,
      description: "Overdue",
      amountCents: 7000,
      dueDate: "2026-03-01",
    });
    const today = "2026-04-01";
    const overdue = (await data.overdueByPatient(a, today)).get(patientA);
    if (!overdue) throw new Error("expected an overdue charge");
    const draft = { patientId: patientA, ...overdue, message: "Hi Alice, $70.00 is overdue." };
    const meta = { model: "mock", mock: true };

    // B cannot store a draft for A's patient, even with A's exact figures.
    expect(await data.saveReminderDrafts(b, "", today, [draft], meta)).toMatchObject({ saved: 0, rejected: 1 });
    expect((await data.listReminders(b)).drafts).toHaveLength(0);

    expect(await data.saveReminderDrafts(a, "", today, [draft], meta)).toMatchObject({ saved: 1 });
    const id = (await data.listReminders(a)).drafts[0]?.id ?? "";
    await expect(data.editReminder(b, id, "Hacked")).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(data.decideReminder(b, "", id, "sent", "Hacked")).rejects.toBeInstanceOf(data.NotFoundError);
    await expect(data.decideReminder(b, "", id, "dismissed")).rejects.toBeInstanceOf(data.NotFoundError);
    expect((await data.listReminders(b)).history).toHaveLength(0);

    const mine = (await data.listReminders(a)).drafts[0];
    expect(mine?.message).toBe(draft.message);
    expect(mine?.status).toBe("draft");
  });
});
