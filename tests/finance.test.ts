import { describe, expect, it } from "vitest";
import { chargeState, type PaymentMethod, type SummaryEntry, summarize } from "@/lib/finance";

let n = 0;
const e = (
  date: string,
  type: "income" | "expense",
  amountCents: number,
  paymentMethod: PaymentMethod = "card",
  category = "",
): SummaryEntry => ({
  id: `e${++n}`,
  date,
  type,
  description: "x",
  category,
  amountCents,
  paymentMethod,
  createdAt: new Date(`${date}T10:00:${String(n % 60).padStart(2, "0")}Z`),
});

const data = [
  e("2026-03-01", "income", 10000, "card", "Consultation"),
  e("2026-03-01", "expense", 3000, "pix", "Rent"),
  e("2026-03-15", "income", 5000, "cash", ""),
  e("2026-04-02", "income", 7000, "pix", "Procedure"),
  e("2025-12-31", "income", 999, "card", "Consultation"),
];

describe("summarize (legacy rules)", () => {
  it("daily: totals, by method, entries, no breakdown rows", () => {
    const s = summarize("day", "2026-03-01", data);
    expect([s.income, s.expense, s.net]).toEqual([10000, 3000, 7000]);
    expect(s.incomeByMethod).toEqual({ card: 10000, cash: 0, pix: 0, check: 0, ach: 0, zelle_venmo: 0, hsa_fsa: 0 });
    expect(s.expenseByMethod.pix).toBe(3000);
    expect(s.rows).toEqual([]);
    expect(s.entries).toHaveLength(2);
  });

  it("monthly: one row per day that has entries", () => {
    const s = summarize("month", "2026-03-20", data);
    expect(s.start).toBe("2026-03-01");
    expect(s.end).toBe("2026-03-31");
    expect(s.rows.map((r) => r.key)).toEqual(["2026-03-01", "2026-03-15"]);
    expect(s.rows[0]).toMatchObject({ income: 10000, expense: 3000, net: 7000 });
  });

  it("yearly: always 12 rows and no entry list", () => {
    const s = summarize("year", "2026-06-01", data);
    expect(s.rows).toHaveLength(12);
    expect(s.rows[2]).toMatchObject({ key: "2026-03", income: 15000, expense: 3000 });
    expect(s.rows[5]).toMatchObject({ income: 0, expense: 0, net: 0 });
    expect(s.entries).toEqual([]);
    expect(s.income).toBe(22000);
  });

  it("categories sorted by type then total desc, empty -> Uncategorized", () => {
    const s = summarize("year", "2026-01-01", data);
    expect(s.categories).toEqual([
      { type: "expense", category: "Rent", total: 3000 },
      { type: "income", category: "Consultation", total: 10000 },
      { type: "income", category: "Procedure", total: 7000 },
      { type: "income", category: "Uncategorized", total: 5000 },
    ]);
  });

  it("monthly handles leap-year February", () => {
    expect(summarize("month", "2028-02-10", []).end).toBe("2028-02-29");
  });
});

describe("chargeState", () => {
  it("open until fully paid", () => {
    expect(chargeState(10000, 4000, "open")).toEqual({ status: "open", remaining: 6000 });
    expect(chargeState(10000, 10000, "open")).toEqual({ status: "paid", remaining: 0 });
    expect(chargeState(10000, 0, "cancelled")).toEqual({ status: "cancelled", remaining: 0 });
  });
});
