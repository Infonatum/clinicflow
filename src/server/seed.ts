/**
 * Deterministic demo data (fictitious names only, never data from any real system).
 * Dates are relative to a reference day so the demo always looks current;
 * SEED_REFERENCE_DATE freezes them for the evals.
 */
import { en, Faker, pt_BR } from "@faker-js/faker";
import { hashPassword } from "better-auth/crypto";
import { eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/db/schema";
import { addDays } from "@/lib/dates";
import { DEMO_ACCOUNTS } from "@/lib/demo";
import type { Locale, PaymentMethod } from "@/lib/locale";
import { buildChunkRows } from "./document-chunks";
import { POLICY_DOCUMENTS } from "./seed-documents";

type Db = PostgresJsDatabase<typeof schema>;
type Method = PaymentMethod;

function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** A valid-looking but fictitious CPF (check digits computed from random digits). */
function fakeCpf(digit: () => number): string {
  const d = Array.from({ length: 9 }, digit);
  for (const len of [9, 10]) {
    const sum = d.slice(0, len).reduce((s, n, i) => s + n * (len + 1 - i), 0);
    d.push(((sum * 10) % 11) % 10);
  }
  const s = d.join("");
  return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9)}`;
}

/**
 * What differs between the English (US) and Portuguese (Brazil) demo clinics. Amount ranges are in
 * the clinic's currency cents. The English values must keep the exact draw sequence the evals expect.
 */
const VARIANTS = {
  en: {
    faker: [en],
    methods: [
      // US private-practice mix.
      { weight: 40, value: "card" },
      { weight: 15, value: "hsa_fsa" },
      { weight: 15, value: "cash" },
      { weight: 10, value: "check" },
      { weight: 10, value: "ach" },
      { weight: 10, value: "zelle_venmo" },
    ],
    phone: (int: (a: number, b: number) => number) => `+1${int(201, 989)}555${String(int(0, 9999)).padStart(4, "0")}`,
    income: { Consultation: "Consultation", Procedure: "Procedure" },
    products: ["Foot cream", "Insoles", "Toe separator"],
    amounts: { consultation: [12000, 25000], procedure: [30000, 90000], product: [2000, 8000] },
    expenses: {
      rent: ["Office rent", 350000],
      utilities: ["Power, water and internet", [30000, 52000]],
      payroll: ["Staff payroll", 620000],
      supplies: ["Clinical supplies", [20000, 70000]],
      taxes: ["Monthly taxes", [80000, 150000]],
      refund: ["Refund to patient", [5000, 15000]],
    },
    transferMethod: "ach",
    chargeDescriptions: ["Treatment plan", "Procedure package", "Orthotic insoles", "Follow-up sessions"],
    chargeAmount: [15000, 120000],
  },
  pt: {
    faker: [pt_BR, en],
    methods: [
      // Brazilian mix: Pix and card dominate.
      { weight: 40, value: "card" },
      { weight: 30, value: "pix" },
      { weight: 20, value: "cash" },
      { weight: 7, value: "ach" },
      { weight: 3, value: "check" },
    ],
    phone: (int: (a: number, b: number) => number) =>
      `+55${int(11, 99)}9${String(int(0, 9999)).padStart(4, "0")}${String(int(0, 9999)).padStart(4, "0")}`,
    income: { Consultation: "Consulta", Procedure: "Procedimento" },
    products: ["Creme para os pés", "Palmilhas", "Separador de dedos"],
    amounts: { consultation: [20000, 45000], procedure: [50000, 150000], product: [3000, 12000] },
    expenses: {
      rent: ["Aluguel do consultório", 450000],
      utilities: ["Luz, água e internet", [45000, 80000]],
      payroll: ["Folha de pagamento", 950000],
      supplies: ["Materiais clínicos", [30000, 110000]],
      taxes: ["Impostos do mês", [120000, 230000]],
      refund: ["Reembolso a paciente", [8000, 25000]],
    },
    transferMethod: "ach",
    chargeDescriptions: [
      "Plano de tratamento",
      "Pacote de procedimentos",
      "Palmilhas ortopédicas",
      "Sessões de retorno",
    ],
    chargeAmount: [25000, 200000],
  },
} as const;

/** Seeds both demo clinics (English and Portuguese). */
export async function seedDemo(db: Db, opts: { referenceDate: string; password: string }) {
  await seedDemoClinic(db, "en", opts);
  await seedDemoClinic(db, "pt", opts);
  return { clinicIds: [DEMO_ACCOUNTS.en.clinicId, DEMO_ACCOUNTS.pt.clinicId] };
}

async function seedDemoClinic(db: Db, locale: Locale, opts: { referenceDate: string; password: string }) {
  const R = opts.referenceDate;
  const V = VARIANTS[locale];
  const A = DEMO_ACCOUNTS[locale];
  const DEMO_CLINIC_ID = A.clinicId;
  const DEMO_USER_ID = A.userId;
  const f = new Faker({ locale: [...V.faker] });
  f.seed(20261212);
  const int = (min: number, max: number) => f.number.int({ min, max });
  const money = (min: number, max: number, step = 500) => Math.round(int(min, max) / step) * step; // cents
  const range = (r: readonly [number, number], step?: number) => money(r[0], r[1], step);
  // One draw per call, so the sequence of later random values is unchanged.
  const method = (): Method => f.helpers.weightedArrayElement(V.methods.map((m) => ({ ...m }))) as Method;

  // Policy documents and their embedded chunks, built before the transaction (a real embedding provider is a
  // network call). Deterministic ids, so a reseed replaces the same rows.
  const documents = POLICY_DOCUMENTS[locale].map((d) => ({
    id: `${A.idPrefix}-doc-${d.slug}`,
    clinicId: DEMO_CLINIC_ID,
    title: d.title,
    locale,
    body: d.body,
  }));
  const chunks = (await Promise.all(documents.map((d) => buildChunkRows(d)))).flat();

  await db.transaction(async (tx) => {
    // Clinic and user are kept (so open demo sessions survive a reset); domain rows are recreated.
    await tx
      .insert(schema.clinics)
      .values({ id: DEMO_CLINIC_ID, name: A.clinicName, isDemo: true })
      .onConflictDoUpdate({ target: schema.clinics.id, set: { name: A.clinicName, isDemo: true } });
    await tx
      .insert(schema.user)
      .values({ id: DEMO_USER_ID, name: "Demo", email: A.email, emailVerified: true, clinicId: DEMO_CLINIC_ID })
      .onConflictDoNothing();
    const hash = await hashPassword(opts.password);
    await tx.delete(schema.account).where(eq(schema.account.userId, DEMO_USER_ID));
    await tx.insert(schema.account).values({
      id: `${A.idPrefix}-account`,
      accountId: DEMO_USER_ID,
      providerId: "credential",
      userId: DEMO_USER_ID,
      password: hash,
    });

    await tx.delete(schema.collectionReminders).where(eq(schema.collectionReminders.clinicId, DEMO_CLINIC_ID));
    await tx.delete(schema.cashEntries).where(eq(schema.cashEntries.clinicId, DEMO_CLINIC_ID));
    await tx.delete(schema.charges).where(eq(schema.charges.clinicId, DEMO_CLINIC_ID));
    await tx.delete(schema.patients).where(eq(schema.patients.clinicId, DEMO_CLINIC_ID));
    await tx.delete(schema.assistantRequests).where(eq(schema.assistantRequests.clinicId, DEMO_CLINIC_ID));
    // The data moves with the reference date, so old AI reports no longer match it (the cron writes new ones).
    await tx.delete(schema.aiReports).where(eq(schema.aiReports.clinicId, DEMO_CLINIC_ID));
    // Deleting a document cascades to its chunks. No random draws here: the Faker sequence below is unchanged.
    await tx.delete(schema.clinicDocuments).where(eq(schema.clinicDocuments.clinicId, DEMO_CLINIC_ID));
    await tx.insert(schema.clinicDocuments).values(documents);
    await tx.insert(schema.clinicDocumentChunks).values(chunks);

    // ---------------------------------------------------------------- patients
    const patients = Array.from({ length: 40 }, (_, i) => {
      const first = f.person.firstName();
      const last = f.person.lastName();
      return {
        id: `${A.idPrefix}-patient-${String(i + 1).padStart(2, "0")}`,
        clinicId: DEMO_CLINIC_ID,
        fullName: `${first} ${last}`,
        phone: V.phone(int),
        email: f.datatype.boolean(0.7)
          ? `${first}.${last}@example.com`.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, "").toLowerCase()
          : null,
        birthDate: addDays(R, -int(18 * 365, 85 * 365)),
        taxId: null,
        notes: null,
        archivedAt: i >= 36 ? new Date(`${addDays(R, -int(30, 200))}T12:00:00Z`) : null,
        createdAt: new Date(`${addDays(R, -int(700, 1100))}T12:00:00Z`),
      };
    });
    // CPF only exists in the Portuguese demo; drawn after everything else so the English sequence is unchanged.
    if (locale === "pt") for (const p of patients) (p as { taxId: string | null }).taxId = fakeCpf(() => int(0, 9));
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
              ? range(V.amounts.consultation)
              : kind === "Procedure"
                ? range(V.amounts.procedure)
                : range(V.amounts.product);
          const m = method();
          entries.push({
            clinicId: DEMO_CLINIC_ID,
            date: day,
            type: "income",
            description: kind === "Product sale" ? f.helpers.arrayElement([...V.products]) : V.income[kind],
            category: kind,
            amountCents,
            paymentMethod: m,
            patientId: p.id,
            createdAt: at(day),
          });
        }
      }
      const expense = (description: string, category: string, amountCents: number, m: Method = V.transferMethod) =>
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
      const X = V.expenses;
      if (dom === 5) expense(X.rent[0], "Rent", X.rent[1]);
      if (dom === 10) expense(X.utilities[0], "Utilities", range(X.utilities[1], 100));
      if (dom === 1) expense(X.payroll[0], "Salaries", X.payroll[1]);
      if (dom === 8 || dom === 22)
        expense(X.supplies[0], "Supplies", range(X.supplies[1], 100), f.helpers.arrayElement(["card", "ach"] as const));
      if (dom === 20) expense(X.taxes[0], "Taxes", range(X.taxes[1], 100));
      if (dom === 15 && f.datatype.boolean(0.3)) expense(X.refund[0], "Refund", range(X.refund[1]), "card");
    }
    // ---------------------------------------------------------------- charges
    const chargePatients = f.helpers.arrayElements(active, 16);
    const charges: (typeof schema.charges.$inferInsert)[] = chargePatients.map((p, i) => {
      const due = addDays(R, i < 6 ? -int(5, 60) : i < 11 ? int(1, 30) : -int(30, 120)); // 0-5 overdue, 6-10 upcoming, 11-15 older
      const status: "open" | "paid" | "cancelled" = i < 11 ? "open" : i < 14 ? "paid" : "cancelled";
      return {
        id: `${A.idPrefix}-charge-${String(i + 1).padStart(2, "0")}`,
        clinicId: DEMO_CLINIC_ID,
        patientId: p.id,
        description: f.helpers.arrayElement([...V.chargeDescriptions]),
        amountCents: range(V.chargeAmount, 1000),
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
}
