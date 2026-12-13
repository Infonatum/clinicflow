import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Integration test: needs a migrated Postgres (DATABASE_URL). Skipped when not configured.
describe.skipIf(!process.env.DATABASE_URL)("per-clinic quotas", () => {
  let db: typeof import("@/db")["db"];
  let schema: typeof import("@/db")["schema"];
  let data: typeof import("@/server/data");
  let clinicId = "";

  beforeAll(async () => {
    ({ db, schema } = await import("@/db"));
    data = await import("@/server/data");
    const [clinic] = await db.insert(schema.clinics).values({ name: "Quota test" }).returning();
    clinicId = clinic?.id ?? "";
  });

  afterAll(async () => {
    await db.delete(schema.patients).where(eq(schema.patients.clinicId, clinicId));
    await db.delete(schema.clinicDocuments).where(eq(schema.clinicDocuments.clinicId, clinicId));
    await db.delete(schema.clinics).where(eq(schema.clinics.id, clinicId));
  });

  it("refuses a new patient once the clinic holds the maximum", async () => {
    const patient = { fullName: "Quota Test", phone: "+12125550100", email: null, birthDate: null, notes: null };
    await db
      .insert(schema.patients)
      .values(Array.from({ length: data.QUOTAS.patients - 1 }, () => ({ ...patient, clinicId })));
    await expect(data.createPatient(clinicId, patient)).resolves.toBeTruthy();
    await expect(data.createPatient(clinicId, patient)).rejects.toMatchObject({ key: "errors.quota" });
  });

  it("refuses a new policy document once the clinic holds the maximum, but still allows edits", async () => {
    const doc = { title: "Policy", locale: "en" as const, body: "Late fee of $25 after 30 days." };
    let last = "";
    for (let i = 0; i < data.QUOTAS.documents; i++) last = (await data.saveClinicDocument(clinicId, doc)).id;
    await expect(data.saveClinicDocument(clinicId, doc)).rejects.toMatchObject({ key: "errors.quota" });
    await expect(data.saveClinicDocument(clinicId, { ...doc, title: "Edited" }, last)).resolves.toBeTruthy();
  });

  it("caps paid document embeddings per clinic and skips re-embedding unchanged text", async () => {
    const { LIMITS } = await import("@/server/rate-limit");
    await db.delete(schema.clinicDocuments).where(eq(schema.clinicDocuments.clinicId, clinicId));
    await db.execute(sql`DELETE FROM app_rate_limits`);
    // A fake Voyage endpoint: counts calls and returns one unit vector per input.
    let calls = 0;
    vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
      calls++;
      const { input } = JSON.parse(init.body) as { input: string[] };
      const data = input.map((_, index) => ({ index, embedding: [1, ...Array(1023).fill(0)] }));
      return new Response(JSON.stringify({ data }), { status: 200 });
    });
    const saved = process.env.VOYAGE_API_KEY;
    process.env.VOYAGE_API_KEY = "test-key-not-real";
    try {
      const doc = { title: "Deposits", locale: "en" as const, body: "A deposit is due when a package is booked." };
      const { id } = await data.saveClinicDocument(clinicId, doc);
      expect(calls).toBe(1);
      await data.saveClinicDocument(clinicId, { ...doc, locale: "pt" }, id); // same text: no new embedding
      expect(calls).toBe(1);
      expect((await data.getClinicDocument(clinicId, id)).locale).toBe("pt");
      for (let i = 1; i < LIMITS.documentEmbedsPerClinic.max; i++) {
        await data.saveClinicDocument(clinicId, { ...doc, body: `${doc.body} Version ${i}.` }, id);
      }
      expect(calls).toBe(LIMITS.documentEmbedsPerClinic.max);
      await expect(data.saveClinicDocument(clinicId, { ...doc, body: "One edit too many." }, id)).rejects.toMatchObject(
        { key: "errors.embeddingLimit" },
      );
      expect(calls).toBe(LIMITS.documentEmbedsPerClinic.max);
    } finally {
      vi.unstubAllGlobals();
      if (saved === undefined) delete process.env.VOYAGE_API_KEY;
      else process.env.VOYAGE_API_KEY = saved;
      await db.execute(sql`DELETE FROM app_rate_limits`);
    }
  });
});
