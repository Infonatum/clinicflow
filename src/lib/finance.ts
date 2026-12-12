/**
 * Pure financial summary rules (ported from the legacy system, see docs/extraction.md §3.3).
 * The Python assistant implements the same rules; the evals check both agree on the demo data.
 */
import { type Period, periodRange } from "./dates";
import { PAYMENT_METHODS, type PaymentMethod } from "./locale";

export { PAYMENT_METHODS, type PaymentMethod };
export type EntryType = "income" | "expense";

export const DEFAULT_CATEGORIES: Record<EntryType, string[]> = {
  income: ["Consultation", "Procedure", "Product sale", "Other income"],
  expense: ["Rent", "Supplies", "Utilities", "Salaries", "Taxes", "Refund", "Other expense"],
};
export const UNCATEGORIZED = "Uncategorized";

export type SummaryEntry = {
  id: string;
  date: string;
  type: EntryType;
  description: string;
  category: string;
  amountCents: number;
  paymentMethod: PaymentMethod;
  createdAt: Date;
};

export type SummaryRow = { key: string; income: number; expense: number; net: number };
export type CategoryTotal = { type: EntryType; category: string; total: number };

export type FinancialSummary<E extends SummaryEntry = SummaryEntry> = {
  period: Period;
  start: string;
  end: string;
  income: number;
  expense: number;
  net: number;
  incomeByMethod: Record<PaymentMethod, number>;
  expenseByMethod: Record<PaymentMethod, number>;
  rows: SummaryRow[]; // month: one per day with entries; year: always 12
  categories: CategoryTotal[];
  entries: E[]; // empty for the yearly report
};

const zeroMethods = () => Object.fromEntries(PAYMENT_METHODS.map((m) => [m, 0])) as Record<PaymentMethod, number>;

export function sortEntries<E extends SummaryEntry>(entries: E[]): E[] {
  return [...entries].sort(
    (a, b) => a.date.localeCompare(b.date) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
}

export function summarize<E extends SummaryEntry>(period: Period, ref: string, all: E[]): FinancialSummary<E> {
  const { start, end } = periodRange(period, ref);
  const entries = sortEntries(all.filter((e) => e.date >= start && e.date <= end));
  const total = { income: 0, expense: 0 };
  const byMethod = { income: zeroMethods(), expense: zeroMethods() };
  const byKey = new Map<string, { income: number; expense: number }>();
  const byCategory = new Map<string, number>();

  for (const e of entries) {
    total[e.type] += e.amountCents;
    byMethod[e.type][e.paymentMethod] += e.amountCents;
    const key = period === "year" ? e.date.slice(0, 7) : e.date;
    const bucket = byKey.get(key) ?? { income: 0, expense: 0 };
    bucket[e.type] += e.amountCents;
    byKey.set(key, bucket);
    const cat = `${e.type}\u0000${e.category || UNCATEGORIZED}`;
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + e.amountCents);
  }

  let rows: SummaryRow[] = [];
  if (period === "month") {
    rows = [...byKey.keys()].sort().map((key) => {
      const v = byKey.get(key) ?? { income: 0, expense: 0 };
      return { key, income: v.income, expense: v.expense, net: v.income - v.expense };
    });
  } else if (period === "year") {
    const year = start.slice(0, 4);
    rows = Array.from({ length: 12 }, (_, i) => {
      const key = `${year}-${String(i + 1).padStart(2, "0")}`;
      const v = byKey.get(key) ?? { income: 0, expense: 0 };
      return { key, income: v.income, expense: v.expense, net: v.income - v.expense };
    });
  }

  const categories = [...byCategory.entries()]
    .map(([k, totalCents]) => {
      const [type, category] = k.split("\u0000") as [EntryType, string];
      return { type, category, total: totalCents };
    })
    .sort((a, b) => a.type.localeCompare(b.type) || b.total - a.total);

  return {
    period,
    start,
    end,
    income: total.income,
    expense: total.expense,
    net: total.income - total.expense,
    incomeByMethod: byMethod.income,
    expenseByMethod: byMethod.expense,
    rows,
    categories,
    entries: period === "year" ? [] : entries,
  };
}

/** A charge is paid once linked income reaches its amount; overpaying is refused upstream. */
export function chargeState(amountCents: number, paidCents: number, status: "open" | "paid" | "cancelled") {
  if (status === "cancelled") return { status, remaining: 0 } as const;
  const remaining = Math.max(amountCents - paidCents, 0);
  return { status: remaining === 0 ? ("paid" as const) : ("open" as const), remaining };
}
