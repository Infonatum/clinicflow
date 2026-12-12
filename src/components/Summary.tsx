import { getTranslations } from "next-intl/server";
import type { FinancialSummary } from "@/lib/finance";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/finance";
import { formatter } from "@/lib/format";
import type { Locale } from "@/lib/locale";
import { Stat } from "./ui";

export async function Totals({
  s,
  locale,
  balanceLabel,
}: {
  s: FinancialSummary;
  locale: Locale;
  balanceLabel: string;
}) {
  const t = await getTranslations("reports");
  const f = formatter(locale);
  return (
    <div className="mb-6 grid gap-4 md:grid-cols-3">
      <Stat label={t("received")} value={f.money(s.income)} tone="green" />
      <Stat label={t("spent")} value={f.money(s.expense)} tone="red" />
      <Stat label={balanceLabel} value={f.money(s.net)} tone={s.net < 0 ? "red" : "neutral"} />
    </div>
  );
}

export async function ByMethod({ s, locale }: { s: FinancialSummary; locale: Locale }) {
  const t = await getTranslations();
  const f = formatter(locale);
  const offered: readonly PaymentMethod[] = f.settings.paymentMethods;
  // This language's methods, then any other method that has amounts in the period.
  const methods = [
    ...offered,
    ...PAYMENT_METHODS.filter((m) => !offered.includes(m) && (s.incomeByMethod[m] || s.expenseByMethod[m])),
  ];
  return (
    <div className="card mb-6 overflow-x-auto p-0">
      <table className="w-full">
        <thead className="border-b bg-zinc-50">
          <tr>
            <th className="th">{t("cash.byMethod")}</th>
            <th className="th text-right">{t("cash.income")}</th>
            <th className="th text-right">{t("cash.expense")}</th>
            <th className="th text-right">{t("cash.net")}</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {methods.map((m) => {
            const i = s.incomeByMethod[m];
            const e = s.expenseByMethod[m];
            return (
              <tr key={m}>
                <td className="td font-medium">{t(`methods.${m}`)}</td>
                <td className="td text-right tabular-nums text-emerald-700">{f.money(i)}</td>
                <td className="td text-right tabular-nums text-red-700">{f.money(e)}</td>
                <td className={`td text-right font-semibold tabular-nums ${i - e < 0 ? "text-red-700" : ""}`}>
                  {f.money(i - e)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
