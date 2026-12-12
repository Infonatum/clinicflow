import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { CashBook } from "@/components/CashBook";
import { ByMethod, Totals } from "@/components/Summary";
import { PageHeader } from "@/components/ui";
import { localeContext } from "@/i18n/server";
import { requireSession } from "@/lib/auth";
import { addDays, isIsoDate } from "@/lib/dates";
import { formatter } from "@/lib/format";
import { financialSummary } from "@/server/data";
import { formOptions } from "@/server/options";

export default async function CashPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { clinicId } = await requireSession();
  const { locale, today } = await localeContext();
  const sp = await searchParams;
  const day = sp.date && isIsoDate(sp.date) ? sp.date : today;
  const t = await getTranslations();
  const f = formatter(locale);
  const [s, options] = await Promise.all([financialSummary(clinicId, "day", day), formOptions(clinicId, locale)]);
  const rows = s.entries.map((e) => ({
    ...e,
    patientName: (e as { patientName?: string | null }).patientName ?? null,
  }));
  return (
    <>
      <PageHeader title={t("cash.title")} subtitle={`${f.date(day)} · ${f.weekday(day)}`} />
      <div className="card no-print mb-6 flex flex-wrap items-center gap-2 py-3">
        <Link className="btn-ghost px-2" href={`/cash?date=${addDays(day, -1)}`} aria-label={t("common.previous")}>
          <ChevronLeft className="size-5" aria-hidden />
        </Link>
        <form className="flex items-center gap-2">
          <input className="input w-44" type="date" name="date" defaultValue={day} aria-label={t("common.date")} />
          <button className="btn-secondary" type="submit">
            OK
          </button>
        </form>
        <Link className="btn-ghost px-2" href={`/cash?date=${addDays(day, 1)}`} aria-label={t("common.next")}>
          <ChevronRight className="size-5" aria-hidden />
        </Link>
        {day !== today && (
          <Link className="btn-ghost" href="/cash">
            {t("common.today")}
          </Link>
        )}
      </div>
      <Totals s={s} locale={locale} balanceLabel={t("cash.dayTotal")} />
      <ByMethod s={s} locale={locale} />
      <CashBook day={day} rows={rows} {...options} />
    </>
  );
}
