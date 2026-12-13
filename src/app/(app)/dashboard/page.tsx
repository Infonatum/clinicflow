import { Sparkles } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { AiReportCard } from "@/components/AiReportCard";
import { CashBook } from "@/components/CashBook";
import { NewChargeButton } from "@/components/ChargeActions";
import { ChargesTable } from "@/components/ChargesTable";
import { Empty, PageHeader, Stat } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { previousMonth } from "@/lib/ai-report";
import { requireSession } from "@/lib/auth";
import { formatter } from "@/lib/format";
import { financialSummary, latestAiReport, listCharges } from "@/server/data";
import { formOptions } from "@/server/options";

export default async function Dashboard() {
  const { clinicId } = await requireSession();
  const { locale, today } = await localeContext();
  const t = await getTranslations();
  const f = formatter(locale);
  const [day, month, open, options, aiReport] = await Promise.all([
    financialSummary(clinicId, "day", today),
    financialSummary(clinicId, "month", today),
    listCharges(clinicId, { status: "open" }),
    formOptions(clinicId, locale),
    latestAiReport(clinicId, locale),
  ]);
  const totalOpen = open.reduce((sum, c) => sum + c.remainingCents, 0);
  const overdue = open.filter((c) => c.dueDate < today).length;
  return (
    <>
      <PageHeader title={t("dashboard.title")} subtitle={`${f.date(today)} · ${f.weekday(today)}`} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Stat label={t("dashboard.todayIncome")} value={f.money(day.income)} tone="green" />
        <Stat label={t("dashboard.monthIncome")} value={f.money(month.income)} tone="green" />
        <Stat label={t("dashboard.monthNet")} value={f.money(month.net)} tone={month.net < 0 ? "red" : "neutral"} />
        <a href="#outstanding">
          <Stat label={t("dashboard.openCharges")} value={String(open.length)} />
        </a>
        <a href="#outstanding">
          <Stat label={t("dashboard.overdueCharges")} value={String(overdue)} tone={overdue ? "red" : "neutral"} />
        </a>
      </div>
      <div className="mb-8">
        <AiReportCard row={aiReport} month={previousMonth(today)} locale={locale} compact />
      </div>
      <section className="mb-8">
        <CashBook
          title={t("dashboard.today")}
          day={today}
          rows={day.entries.map((e) => ({
            ...e,
            patientName: (e as { patientName?: string | null }).patientName ?? null,
          }))}
          {...options}
        />
      </section>
      <section id="outstanding" className="mb-8 scroll-mt-6">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-bold">{t("charges.title")}</h2>
            <p className="text-sm text-zinc-500">
              {t("charges.subtitle")} {t("charges.totalOpen")}: {f.money(totalOpen)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {overdue > 0 && (
              <Link href="/collections" className="btn-secondary">
                <Sparkles className="size-4" aria-hidden /> {t("collections.open")}
              </Link>
            )}
            <NewChargeButton patients={options.patients} today={today} />
          </div>
        </div>
        {open.length === 0 ? (
          <Empty>{t("charges.noneOpen")}</Empty>
        ) : (
          <div className="card p-0">
            <ChargesTable rows={open} locale={locale} today={today} />
          </div>
        )}
      </section>
    </>
  );
}
