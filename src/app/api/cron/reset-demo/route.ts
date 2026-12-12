import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { todayIn } from "@/lib/dates";
import { deleteExpiredSandboxes } from "@/server/demo-sandbox";
import { pruneRateLimits } from "@/server/rate-limit";
import { seedDemo } from "@/server/seed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization") ?? "";
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

/**
 * Called daily by Vercel Cron (vercel.json). Recreates the template demo clinics' fictitious data,
 * deletes expired visitor sandboxes and prunes old rate-limit windows.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const password = process.env.DEMO_USER_PASSWORD;
  if (!password) return NextResponse.json({ error: "not configured" }, { status: 500 });
  await seedDemo(db, { referenceDate: todayIn("UTC"), password });
  await deleteExpiredSandboxes();
  await pruneRateLimits();
  return NextResponse.json({ ok: true });
}
