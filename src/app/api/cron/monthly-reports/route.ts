import { NextResponse } from "next/server";
import { runMonthlyReports } from "@/server/ai-report";
import { cronAuthorized } from "@/server/cron-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called daily by Vercel Cron (vercel.json), after reset-demo: writes last month's AI report for the template
 * demo clinics and for real clinics that lack it, a few clinics per run (see runMonthlyReports).
 */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const results = await runMonthlyReports();
  const count = (status: string) => results.filter((r) => r.status === status).length;
  return NextResponse.json({ ok: true, generated: count("ok"), failed: count("error"), capped: count("capped") > 0 });
}
