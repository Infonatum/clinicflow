import { getTranslations } from "next-intl/server";
import { PrintButton } from "@/components/PrintButton";
import { CategoryLabel, ReportEntries } from "@/components/ReportEntries";
import { ByMethod, Totals } from "@/components/Summary";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { isIsoDate, type Period } from "@/lib/dates";
import { formatter } from "@/lib/format";
import { financialSummary } from "@/server/data";

function refDate(period: Period, raw: string | undefined, today: string): string {
  if (!raw) return today;
  if (period === "year" && /^\d{4}$/.test(raw)) return `${raw}-01-01`;
  if (period === "month" && /^\d{4}-\d{2}$/.test(raw) && isIsoDate(`${raw}-01`)) return `${raw}-01`;
  return isIsoDate(raw) ? raw : today;
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; date?: string }>;
}) {
  const { clinicId } = await requireSession();
  const { locale, today } = await localeContext();
  const sp = await searchParams;
  const period: Period = sp.period === "day" || sp.period === "year" ? sp.period : "month";
  const ref = refDate(period, sp.date, today);
  const t = await getTranslations();
  const f = formatter(locale);
  const s = await financialSummary(clinicId, period, ref);
  const title =
    period === "day"
      ? t("reports.dailyTitle", { date: f.date(ref) })
      : period === "month"
        ? t("reports.monthlyTitle", { month: f.month(ref) })
        : t("reports.yearlyTitle", { year: ref.slice(0, 4) });
  const max = Math.max(1, ...s.rows.map((r) => Math.max(r.income, r.expense)));
  return (
    <>
      <PageHeader title={t("reports.title")} actions={<PrintButton label={t("common.print")} />} />
      <form className="card no-print mb-6 flex flex-wrap items-end gap-4 py-3">
        <div>
          <label className="label" htmlFor="period">
            {t("reports.period")}
          </label>
          <select className="input w-40" id="period" name="period" defaultValue={period}>
            <option value="day">{t("reports.daily")}</option>
            <option value="month">{t("reports.monthly")}</option>
            <option value="year">{t("reports.yearly")}</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="date">
            {t("common.date")}
          </label>
          {period === "day" && <input className="input w-44" id="date" type="date" name="date" defaultValue={ref} />}
          {period === "month" && (
            <input className="input w-44" id="date" type="month" name="date" defaultValue={ref.slice(0, 7)} />
          )}
          {period === "year" && (
            <input
              className="input w-28"
              id="date"
              type="number"
              min={2000}
              max={2100}
              name="date"
              defaultValue={ref.slice(0, 4)}
            />
          )}
        </div>
        <button className="btn-secondary" type="submit">
          OK
        </button>
      </form>

      <h2 className="mb-4 text-xl font-bold">{title}</h2>
      <Totals s={s} locale={locale} balanceLabel={t("reports.balance")} />
      <ByMethod s={s} locale={locale} />

      {period === "year" && (
        <div className="card mb-6" role="img" aria-label={t("reports.byMonth")}>
          <div className="flex h-44 items-end gap-2">
            {s.rows.map((r) => (
              <div key={r.key} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-36 w-full items-end justify-center gap-0.5">
                  <div
                    className="w-1/2 rounded-t bg-emerald-500"
                    style={{ height: `${(r.income / max) * 100}%` }}
                    title={f.money(r.income)}
                  />
                  <div
                    className="w-1/2 rounded-t bg-red-400"
                    style={{ height: `${(r.expense / max) * 100}%` }}
                    title={f.money(r.expense)}
                  />
                </div>
                <span className="text-[10px] uppercase text-zinc-500">{f.monthName(r.key).slice(0, 3)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {s.rows.length > 0 && (
        <div className="card mb-6 overflow-x-auto p-0">
          <h3 className="border-b px-4 py-3 font-bold">
            {period === "year" ? t("reports.byMonth") : t("reports.byDay")}
          </h3>
          <table className="w-full">
            <thead className="border-b bg-zinc-50">
              <tr>
                <th className="th">{period === "year" ? t("reports.byMonth") : t("common.date")}</th>
                <th className="th text-right">{t("reports.received")}</th>
                <th className="th text-right">{t("reports.spent")}</th>
                <th className="th text-right">{t("common.total")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {s.rows.map((r) => (
                <tr key={r.key}>
                  <td className="td font-medium capitalize">
                    {period === "year" ? f.monthName(r.key) : f.dayLabel(r.key)}
                  </td>
                  <td className="td text-right tabular-nums text-emerald-700">{f.money(r.income)}</td>
                  <td className="td text-right tabular-nums text-red-700">{f.money(r.expense)}</td>
                  <td className={`td text-right font-semibold tabular-nums ${r.net < 0 ? "text-red-700" : ""}`}>
                    {f.money(r.net)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {s.categories.length > 0 && (
        <div className="card mb-6 overflow-x-auto p-0">
          <h3 className="border-b px-4 py-3 font-bold">{t("reports.byCategory")}</h3>
          <table className="w-full">
            <tbody className="divide-y">
              {s.categories.map((c) => (
                <tr key={`${c.type}-${c.category}`}>
                  <td className="td w-28">
                    <Badge tone={c.type === "income" ? "green" : "red"}>{t(`cash.${c.type}`)}</Badge>
                  </td>
                  <td className="td font-medium">
                    <CategoryLabel value={c.category} />
                  </td>
                  <td className="td text-right font-semibold tabular-nums">{f.money(c.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {s.entries.length > 0 && (
        <div className="card mb-6 p-0">
          <ReportEntries rows={s.entries} />
        </div>
      )}
      {s.income === 0 && s.expense === 0 && <Empty>{t("reports.empty")}</Empty>}
      <p className="mt-6 hidden text-xs text-zinc-500 print:block">
        {t("reports.issuedAt", { when: f.dateTime(new Date()) })}
      </p>
    </>
  );
}
