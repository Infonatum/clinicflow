import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ReportEntries } from "@/components/ReportEntries";
import { Empty, PageHeader, Stat } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { formatter } from "@/lib/format";
import { financialSummary, listCharges } from "@/server/data";

export default async function Dashboard() {
  const { clinicId } = await requireSession();
  const { locale, today } = await localeContext();
  const t = await getTranslations();
  const f = formatter(locale);
  const [day, month, open] = await Promise.all([
    financialSummary(clinicId, "day", today),
    financialSummary(clinicId, "month", today),
    listCharges(clinicId, { status: "open" }),
  ]);
  const overdue = open.filter((c) => c.dueDate < today).length;
  const recent = [...month.entries].reverse().slice(0, 8);
  return (
    <>
      <PageHeader title={t("dashboard.title")} subtitle={`${f.date(today)} · ${f.weekday(today)}`} />
      <div className="mb-6 grid gap-4 md:grid-cols-4">
        <Stat label={t("dashboard.todayIncome")} value={f.money(day.income)} tone="green" />
        <Stat label={t("dashboard.monthIncome")} value={f.money(month.income)} tone="green" />
        <Stat label={t("dashboard.monthNet")} value={f.money(month.net)} tone={month.net < 0 ? "red" : "neutral"} />
        <Link href="/charges">
          <Stat
            label={t("dashboard.openCharges")}
            value={`${open.length} · ${t("dashboard.overdueCount", { count: overdue })}`}
            tone={overdue ? "red" : "neutral"}
          />
        </Link>
      </div>
      <h2 className="mb-2 font-bold">{t("dashboard.recent")}</h2>
      {recent.length === 0 ? (
        <Empty>{t("common.none")}</Empty>
      ) : (
        <div className="card p-0">
          <ReportEntries rows={recent} />
        </div>
      )}
    </>
  );
}
