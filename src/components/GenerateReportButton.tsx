"use client";

import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { generateReportNow } from "@/actions/ai-report";

/** "Generate now": asks the AI for this month's report again (rate-limited on the server). */
export function GenerateReportButton({ month, hasReport }: { month: string; hasReport: boolean }) {
  const t = useTranslations();
  const [state, action, pending] = useActionState(generateReportNow, null);
  return (
    <form action={action} className="no-print flex flex-col items-end gap-1">
      <input type="hidden" name="month" value={month} />
      <button type="submit" className="btn-secondary" disabled={pending} aria-busy={pending}>
        <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} aria-hidden />
        {pending ? t("aiReport.generating") : hasReport ? t("aiReport.regenerate") : t("aiReport.generate")}
      </button>
      {state?.error && (
        <p role="alert" className="text-xs text-red-600">
          {t(state.error as never)}
        </p>
      )}
    </form>
  );
}
