import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
});
