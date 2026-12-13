import { CheckCircle2, CircleAlert, Sparkles } from "lucide-react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { figureSourceHref, type MonthlyReport } from "@/lib/ai-report";
import { periodRange } from "@/lib/dates";
import { formatter } from "@/lib/format";
import type { Locale } from "@/lib/locale";
import { GenerateReportButton } from "./GenerateReportButton";
import { Badge } from "./ui";

export type AiReportView = {
  month: string;
  periodEnd: string;
  report: MonthlyReport;
  model: string;
  mock: boolean;
  trigger: string;
  createdAt: Date;
};

/**
 * The monthly AI report: what the model wrote, every figure with its check against the tool output and a
 * link to the numbers in the app, and "Generate now". Clearly labeled as AI-generated.
 */
export async function AiReportCard({
  row,
  month,
  locale,
  compact = false,
}: {
  row: AiReportView | null;
  month: string;
  locale: Locale;
  compact?: boolean;
}) {
  const t = await getTranslations();
  const f = formatter(locale);
  const shown = row?.month ?? month;
  // A report written while its month was still in progress covers it only up to periodEnd.
  const partial = row ? row.periodEnd < periodRange("month", `${row.month}-01`).end : false;
  const figures = row ? (compact ? row.report.figures.slice(0, 4) : row.report.figures) : [];
  return (
    <section className="card space-y-4" aria-labelledby="ai-report-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ai-report-title" className="flex items-center gap-2 font-bold">
            <Sparkles className="size-4 text-brand-700" aria-hidden />
            {t("aiReport.title", { month: f.month(shown) })}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge tone="brand">{t("aiReport.aiGenerated")}</Badge>
            {row?.mock && <Badge tone="amber">{t("aiReport.mockBadge")}</Badge>}
            {row && partial && <Badge>{t("aiReport.toDate", { date: f.date(row.periodEnd) })}</Badge>}
          </div>
        </div>
        <GenerateReportButton month={shown} hasReport={Boolean(row)} />
      </div>

      {!row && <p className="text-sm text-zinc-500">{t("aiReport.empty")}</p>}
      {row && (
        <>
          {row.mock && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
              {t("aiReport.mockNotice")}
            </p>
          )}
          <p className="text-zinc-900">{row.report.summary}</p>
          {row.report.highlights.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-700">
              {row.report.highlights.slice(0, 5).map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          )}
          {figures.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                {t("aiReport.figures")}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {figures.map((fig) => {
                  const href = figureSourceHref(fig.source.tool, fig.source.args_json);
                  return (
                    <div key={`${fig.label}-${fig.value}`} className="rounded-lg border border-zinc-200 p-3">
                      <div className="text-xs text-zinc-500">{fig.label}</div>
                      <div className="text-lg font-bold tabular-nums">
                        {fig.kind === "money" ? f.money(fig.value) : fig.value}
                      </div>
                      <div className="mt-1 flex items-center gap-1 text-[11px] text-zinc-500">
                        {fig.verified ? (
                          <CheckCircle2 className="size-3 text-emerald-600" aria-hidden />
                        ) : (
                          <CircleAlert className="size-3 text-amber-600" aria-hidden />
                        )}
                        <span>{fig.verified ? t("aiReport.verified") : t("aiReport.unverified")}</span>
                        {href && (
                          <Link className="ml-auto font-medium text-brand-700 hover:underline" href={href}>
                            {t("aiReport.source")}
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <p className="text-xs text-zinc-500">
            {t("aiReport.meta", {
              when: f.dateTime(row.createdAt),
              how: row.trigger === "cron" ? t("aiReport.byCron") : t("aiReport.byUser"),
              model: row.mock ? t("aiReport.mockModel") : row.model,
            })}
            {compact && (
              <>
                {" · "}
                <Link className="font-medium text-brand-700 hover:underline" href={`/reports?period=ai&date=${shown}`}>
                  {t("aiReport.open")}
                </Link>
              </>
            )}
          </p>
        </>
      )}
    </section>
  );
}
