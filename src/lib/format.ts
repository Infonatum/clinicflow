import { type Locale, settingsFor } from "./locale";
import { formatMoney } from "./money";

export function formatter(locale: Locale) {
  const s = settingsFor(locale);
  const d = (iso: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(s.intl, { timeZone: "UTC", ...opts }).format(
      new Date(`${iso.length === 7 ? `${iso}-01` : iso}T00:00:00Z`),
    );
  return {
    locale,
    settings: s,
    money: (cents: number) => formatMoney(cents, locale),
    date: (iso: string) => d(iso, { dateStyle: "medium" }),
    dayLabel: (iso: string) => d(iso, { day: "2-digit", month: "2-digit", weekday: "short" }),
    weekday: (iso: string) => d(iso, { weekday: "long" }),
    month: (iso: string) => d(iso, { month: "long", year: "numeric" }),
    monthName: (iso: string) => d(iso, { month: "long" }),
    dateTime: (date: Date) =>
      new Intl.DateTimeFormat(s.intl, { timeZone: s.timeZone, dateStyle: "medium", timeStyle: "short" }).format(date),
    amountInput: (cents: number) => (cents / 100).toFixed(2).replace(".", locale === "pt" ? "," : "."),
  };
}
