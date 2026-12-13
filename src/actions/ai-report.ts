"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { localeContext } from "@/i18n/server";
import { isReportMonth } from "@/lib/ai-report";
import { requireSession } from "@/lib/auth";
import { generateMonthlyReport, reportServiceConfig } from "@/server/ai-report";
import { clientIp } from "@/server/client-ip";
import { RuleError } from "@/server/data";
import { consumeAiReport, hit, LIMITS } from "@/server/rate-limit";
import { type ActionResult, str } from "./result";

/** "Generate now": writes (or rewrites) the clinic's AI report for one month in the current language. */
export async function generateReportNow(_: ActionResult, form: FormData): Promise<ActionResult> {
  const { clinicId, userId, isDemo } = await requireSession();
  const { locale, today } = await localeContext();
  const month = str(form, "month");
  if (!isReportMonth(month, today)) return { ok: false, error: "aiReport.badMonth" };
  if (!reportServiceConfig()) return { ok: false, error: "aiReport.unavailable" };
  // A write (it stores a row) and a paid model run: both limits apply, counted before calling the model.
  if (!(await hit(["writes", clinicId], LIMITS.writesPerClinic))) return { ok: false, error: "errors.tooMany" };
  if (!(await consumeAiReport({ clinicId, isDemo, ip: clientIp(await headers()) })))
    return { ok: false, error: "aiReport.limit" };
  try {
    const r = await generateMonthlyReport({ clinicId, month, locale, today, trigger: "manual", userId });
    if (!r.ok) return { ok: false, error: r.error };
  } catch (e) {
    if (e instanceof RuleError) return { ok: false, error: e.key };
    throw e;
  }
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  return { ok: true };
}
