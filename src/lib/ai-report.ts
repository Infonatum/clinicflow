import { z } from "zod";
import { answerSchema } from "./assistant-schema";
import { addDays } from "./dates";

/** A stored monthly report (assistant/schema.py `Report`), validated before it is saved and when it is read. */
export const reportSchema = z.object({
  summary: z.string().min(1),
  highlights: z.array(z.string()),
  figures: answerSchema.shape.figures,
  period_start: z.string(),
  period_end: z.string(),
  confidence: z.enum(["high", "medium", "low"]),
});

/** What POST /api/py/report returns. */
export const reportResponseSchema = z.object({
  report: reportSchema,
  tool_calls: z.array(z.object({ tool: z.string(), args: z.unknown(), error: z.boolean().optional() })),
  usage: z.object({ input_tokens: z.number().int(), output_tokens: z.number().int() }).partial().optional(),
  latency_ms: z.number().int().optional(),
  model: z.string(),
  mock: z.boolean().optional(),
});

export type MonthlyReport = z.infer<typeof reportSchema>;
export type ReportTrigger = "cron" | "manual";

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** The month before `today` (YYYY-MM): the latest complete month, which the daily cron reports on. */
export function previousMonth(today: string): string {
  return addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
}

/** True for YYYY-MM from 2000 up to the current month (reports never cover the future). */
export function isReportMonth(value: string, today: string): boolean {
  const m = MONTH.exec(value);
  return Boolean(m) && Number(m?.[1]) >= 2000 && value <= today.slice(0, 7);
}

/**
 * Where a figure's numbers can be checked in the app: the monthly report of the month the tool was asked about,
 * or the outstanding charges on the Overview.
 */
export function figureSourceHref(tool: string, argsJson: string): string | null {
  if (tool === "list_pending_charges") return "/dashboard#outstanding";
  if (tool !== "get_financial_summary") return null;
  try {
    const args = JSON.parse(argsJson) as { period?: unknown; date?: unknown };
    if (typeof args.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(args.date)) return null;
    const period = args.period === "day" || args.period === "year" ? args.period : "month";
    const date = period === "month" ? args.date.slice(0, 7) : period === "year" ? args.date.slice(0, 4) : args.date;
    return `/reports?period=${period}&date=${date}`;
  } catch {
    return null;
  }
}
