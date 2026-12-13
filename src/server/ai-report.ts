import "server-only";
import { desc, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { previousMonth, type ReportTrigger, reportResponseSchema } from "@/lib/ai-report";
import { signAssistantToken } from "@/lib/assistant-token";
import { todayIn } from "@/lib/dates";
import { DEMO_ACCOUNTS } from "@/lib/demo";
import { type Locale, settingsFor } from "@/lib/locale";
import { siteUrl } from "@/lib/site-url";
import { getAiReport, saveAiReport } from "@/server/data";
import { consume, LIMITS } from "@/server/rate-limit";

export type GenerateError = "aiReport.unavailable" | "aiReport.error";

/** The Python service is reachable and has a model (a real key, or the mock unless ASSISTANT_MOCK=false). */
export function reportServiceConfig(): { secret: string; base: string } | null {
  const secret = process.env.ASSISTANT_TOKEN_SECRET;
  const base = process.env.ASSISTANT_URL ?? siteUrl();
  const modelOff = !process.env.ANTHROPIC_API_KEY && process.env.ASSISTANT_MOCK?.toLowerCase() === "false";
  return secret && base && !modelOff ? { secret, base } : null;
}

/**
 * Asks the assistant service (POST /api/py/report) for one clinic's monthly report and stores it.
 * The clinic id goes only into the signed token; the service's tools read it from there.
 * Callers count the run against the rate limits first.
 */
export async function generateMonthlyReport(p: {
  clinicId: string;
  month: string;
  locale: Locale;
  today: string;
  trigger: ReportTrigger;
  userId: string | null;
}): Promise<{ ok: true } | { ok: false; error: GenerateError }> {
  const config = reportServiceConfig();
  if (!config) return { ok: false, error: "aiReport.unavailable" };
  const token = signAssistantToken({ clinic_id: p.clinicId, locale: p.locale, today: p.today }, config.secret);
  let res: Response;
  try {
    res = await fetch(`${config.base.replace(/\/$/, "")}/api/py/report`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-assistant-token": token },
      body: JSON.stringify({ month: p.month }),
      signal: AbortSignal.timeout(55_000),
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "aiReport.error" };
  }
  if (!res.ok) return { ok: false, error: "aiReport.error" };
  const valid = reportResponseSchema.safeParse(await res.json().catch(() => null));
  if (!valid.success) return { ok: false, error: "aiReport.error" };
  const d = valid.data;
  await saveAiReport(p.clinicId, {
    month: p.month,
    locale: p.locale,
    periodEnd: d.report.period_end || p.today,
    report: d.report,
    toolCalls: d.tool_calls,
    model: d.model,
    mock: Boolean(d.mock),
    trigger: p.trigger,
    createdBy: p.userId,
    inputTokens: d.usage?.input_tokens ?? null,
    outputTokens: d.usage?.output_tokens ?? null,
    latencyMs: d.latency_ms ?? null,
  });
  return { ok: true };
}

/** At most this many reports per cron run, inside the function's 60 s (a real model takes ~10-30 s each). */
export const CRON_BATCH = 4;
const CRON_BUDGET_MS = 40_000;

/**
 * Daily cron: last month's report for the template demo clinics (their data moves with the reseed, so they are
 * regenerated every day) and for real clinics that do not have it yet. Visitor sandboxes are skipped: they
 * start with a copy of their template's report. Each run counts against the assistant's global daily cap.
 */
export async function runMonthlyReports(now = Date.now()) {
  const started = Date.now();
  const templateLocale = new Map<string, Locale>(
    Object.entries(DEMO_ACCOUNTS).map(([locale, a]) => [a.clinicId, locale as Locale]),
  );
  // Templates and real clinics (sandboxes have demo_expires_at). Templates first: the demo shows them.
  const clinics = await db
    .select({ id: schema.clinics.id, isDemo: schema.clinics.isDemo })
    .from(schema.clinics)
    .where(isNull(schema.clinics.demoExpiresAt))
    .orderBy(desc(schema.clinics.isDemo), schema.clinics.createdAt)
    .limit(200);
  const results: { clinicId: string; month: string; status: string }[] = [];
  for (const clinic of clinics) {
    const template = templateLocale.get(clinic.id);
    // A demo clinic that is not a current template (left over from an older seed) gets nothing.
    if (clinic.isDemo && !template) continue;
    const c = { id: clinic.id, locale: template ?? ("en" as Locale) };
    if (results.filter((r) => r.status === "ok" || r.status === "error").length >= CRON_BATCH) break;
    if (Date.now() - started > CRON_BUDGET_MS) break;
    const today = todayIn(settingsFor(c.locale).timeZone, new Date(now));
    const month = previousMonth(today);
    if (!template && (await getAiReport(c.id, month, c.locale))) continue;
    if (!(await consume(["assistant-global"], LIMITS.assistantGlobalPerDay)).ok) {
      results.push({ clinicId: c.id, month, status: "capped" });
      break;
    }
    const r = await generateMonthlyReport({
      clinicId: c.id,
      month,
      locale: c.locale,
      today,
      trigger: "cron",
      userId: null,
    });
    results.push({ clinicId: c.id, month, status: r.ok ? "ok" : "error" });
  }
  return results;
}
