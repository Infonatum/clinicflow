/**
 * Deterministic demo data (fictitious names only, never data from any real system).
 * Dates are relative to a reference day so the demo always looks current;
 * SEED_REFERENCE_DATE freezes them for the evals.
 */
import { en, Faker } from "@faker-js/faker";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/db/schema";
import { addDays } from "@/lib/dates";
import { DEMO_CLINIC_ID, DEMO_EMAIL } from "@/lib/demo";
import type { PaymentMethod } from "@/lib/locale";

const DEMO_USER_ID = "demo-user";

type Db = PostgresJsDatabase<typeof schema>;
type Method = PaymentMethod;

function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

export async function seedDemo(db: Db, opts: { referenceDate: string; password: string }) {
  const R = opts.referenceDate;
  const f = new Faker({ locale: [en] });
  f.seed(20261212);
  const int = (min: number, max: number) => f.number.int({ min, max });
  const money = (min: number, max: number, step = 500) => Math.round(int(min, max) / step) * step; // cents
  const method = (): Method =>
    f.helpers.weightedArrayElement([
      // US private-practice mix (the demo is in English). One draw per call, as before, so the
      // sequence of later random values is unchanged.
      { weight: 40, value: "card" as const },
      { weight: 15, value: "hsa_fsa" as const },
      { weight: 15, value: "cash" as const },
      { weight: 10, value: "check" as const },
      { weight: 10, value: "ach" as const },
      { weight: 10, value: "zelle_venmo" as const },
    ]);

  await db.transaction(async (tx) => {
    // Clinic and user are kept (so open demo sessions survive a reset); domain rows are recreated.
    await tx
      .insert(schema.clinics)
      .values({ id: DEMO_CLINIC_ID, name: "Infonatum Clinic", isDemo: true })
      .onConflictDoUpdate({ target: schema.clinics.id, set: { name: "Infonatum Clinic", isDemo: true } });
    await tx
      .insert(schema.user)
      .values({ id: DEMO_USER_ID, name: "Demo", email: DEMO_EMAIL, emailVerified: true, clinicId: DEMO_CLINIC_ID })
      .onConflictDoNothing();
    const hash = await hashPassword(opts.password);
    await tx.delete(schema.account).where(eq(schema.account.userId, DEMO_USER_ID));
    await tx.insert(schema.account).values({
      id: "demo-account",
      accountId: DEMO_USER_ID,
      providerId: "credential",
      userId: DEMO_USER_ID,
      password: hash,
    });

    await tx.delete(schema.cashEntries).where(eq(schema.cashEntries.clinicId, DEMO_CLINIC_ID));
    await tx.delete(schema.charges).where(eq(schema.charges.clinicId, DEMO_CLINIC_ID));
    await tx.delete(schema.patients).where(eq(schema.patients.clinicId, DEMO_CLINIC_ID));
    await tx.delete(schema.assistantRequests).where(eq(schema.assistantRequests.clinicId, DEMO_CLINIC_ID));

    // ---------------------------------------------------------------- patients
    const patients = Array.from({ length: 40 }, (_, i) => {
      const first = f.person.firstName();
      const last = f.person.lastName();
      return {
        id: `demo-patient-${String(i + 1).padStart(2, "0")}`,
        clinicId: DEMO_CLINIC_ID,
        fullName: `${first} ${last}`,
        phone: `+1${int(201, 989)}555${String(int(0, 9999)).padStart(4, "0")}`,
        email: f.datatype.boolean(0.7) ? `${first}.${last}@example.com`.toLowerCase() : null,
        birthDate: addDays(R, -int(18 * 365, 85 * 365)),
        taxId: null,
        notes: null,
        archivedAt: i >= 36 ? new Date(`${addDays(R, -int(30, 200))}T12:00:00Z`) : null,
        createdAt: new Date(`${addDays(R, -int(700, 1100))}T12:00:00Z`),
      };
    });
    await tx.insert(schema.patients).values(patients);
    const active = patients.filter((p) => !p.archivedAt);

    // ---------------------------------------------------------------- daily income and monthly expenses
    const [ry, rm] = R.split("-").map(Number) as [number, number];
    const startMonth = new Date(Date.UTC(ry, rm - 1 - 23, 1)).toISOString().slice(0, 10);
    const entries: (typeof schema.cashEntries.$inferInsert)[] = [];
    let seq = 0;
    const at = (day: string) =>
      new Date(`${day}T${String(9 + (seq % 9)).padStart(2, "0")}:${String(seq++ % 60).padStart(2, "0")}:00Z`);

    for (let day = startMonth; day <= R; day = addDays(day, 1)) {
      const dow = weekday(day);
      const dom = Number(day.slice(8, 10));
      if (dow !== 0) {
        for (let k = int(2, 6); k > 0; k--) {
          const p = f.helpers.arrayElement(active);
          const kind = f.helpers.weightedArrayElement([
            { weight: 60, value: "Consultation" },
            { weight: 25, value: "Procedure" },
            { weight: 15, value: "Product sale" },
          ]);
          const amountCents =
            kind === "Consultation"
              ? money(12000, 25000)
              : kind === "Procedure"
                ? money(30000, 90000)
                : money(2000, 8000);
          const m = method();
          entries.push({
            clinicId: DEMO_CLINIC_ID,
            date: day,
            type: "income",
            description:
              kind === "Product sale" ? f.helpers.arrayElement(["Foot cream", "Insoles", "Toe separator"]) : kind,
            category: kind,
            amountCents,
            paymentMethod: m,
            patientId: p.id,
            createdAt: at(day),
          });
        }
      }
      const expense = (description: string, category: string, amountCents: number, m: Method = "ach") =>
        entries.push({
          clinicId: DEMO_CLINIC_ID,
          date: day,
          type: "expense",
          description,
          category,
          amountCents,
          paymentMethod: m,
          createdAt: at(day),
        });
      if (dom === 5) expense("Office rent", "Rent", 350000);
      if (dom === 10) expense("Power, water and internet", "Utilities", money(30000, 52000, 100));
      if (dom === 1) expense("Staff payroll", "Salaries", 620000);
      if (dom === 8 || dom === 22)
        expense(
          "Clinical supplies",
          "Supplies",
          money(20000, 70000, 100),
          f.helpers.arrayElement(["card", "ach"] as const),
        );
      if (dom === 20) expense("Monthly taxes", "Taxes", money(80000, 150000, 100));
      if (dom === 15 && f.datatype.boolean(0.3)) expense("Refund to patient", "Refund", money(5000, 15000), "card");
    }
    // ---------------------------------------------------------------- charges
    const chargePatients = f.helpers.arrayElements(active, 16);
    const charges: (typeof schema.charges.$inferInsert)[] = chargePatients.map((p, i) => {
      const due = addDays(R, i < 6 ? -int(5, 60) : i < 11 ? int(1, 30) : -int(30, 120)); // 0-5 overdue, 6-10 upcoming, 11-15 older
      const status: "open" | "paid" | "cancelled" = i < 11 ? "open" : i < 14 ? "paid" : "cancelled";
      return {
        id: `demo-charge-${String(i + 1).padStart(2, "0")}`,
        clinicId: DEMO_CLINIC_ID,
        patientId: p.id,
        description: f.helpers.arrayElement([
          "Treatment plan",
          "Procedure package",
          "Orthotic insoles",
          "Follow-up sessions",
        ]),
        amountCents: money(15000, 120000, 1000),
        dueDate: due,
        status,
        paidAt: status === "paid" ? new Date(`${due}T15:00:00Z`) : null,
        createdAt: new Date(`${addDays(due, -20)}T12:00:00Z`),
      };
    });
    await tx.insert(schema.charges).values(charges);
    charges.forEach((c, i) => {
      const pay = (amountCents: number, day: string) =>
        entries.push({
          clinicId: DEMO_CLINIC_ID,
          date: day > R ? R : day,
          type: "income",
          description: c.description,
          category: "Procedure",
          amountCents,
          paymentMethod: method(),
          patientId: c.patientId,
          chargeId: c.id,
          createdAt: at(day > R ? R : day),
        });
      if (c.status === "paid") pay(c.amountCents, c.dueDate);
      else if (c.status === "open" && (i === 1 || i === 3 || i === 7))
        pay(Math.round(c.amountCents / 2 / 100) * 100, addDays(R, -int(1, 4)));
    });

    for (let i = 0; i < entries.length; i += 500) await tx.insert(schema.cashEntries).values(entries.slice(i, i + 500));
  });
  return { clinicId: DEMO_CLINIC_ID };
}
