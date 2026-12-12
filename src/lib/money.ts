import { type Locale, settingsFor } from "./locale";

export const MAX_AMOUNT_CENTS = 100_000_000;

export function formatMoney(cents: number, locale: Locale): string {
  const s = settingsFor(locale);
  return new Intl.NumberFormat(s.intl, { style: "currency", currency: s.currency }).format(cents / 100);
}

/** Parses "1,234.56" / "1.234,56" / "1234" into integer cents. Returns null when invalid. */
export function parseMoneyToCents(input: string, locale: Locale): number | null {
  let v = input.trim().replace(/[^\d.,-]/g, "");
  if (!v || v.startsWith("-")) return null;
  if (locale === "pt") v = v.replace(/\./g, "").replace(",", ".");
  else v = v.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return null;
  const cents = Math.round(Number(v) * 100);
  return cents > 0 && cents <= MAX_AMOUNT_CENTS ? cents : null;
}
