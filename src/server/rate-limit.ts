import "server-only";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export type Limit = { max: number; windowSeconds: number };

/** Limits used by server actions and routes. Keys are hashed, so no raw IP or email is stored. */
export const LIMITS = {
  loginPerIp: { max: 10, windowSeconds: 60 },
  loginPerEmail: { max: 5, windowSeconds: 900 },
  signupPerIp: { max: 5, windowSeconds: 3600 },
  signupGlobal: { max: 50, windowSeconds: 86400 },
  passwordChangePerUser: { max: 5, windowSeconds: 900 },
  demoPerIp: { max: 5, windowSeconds: 3600 },
  writesPerClinic: { max: 60, windowSeconds: 60 },
  paymentLinksPerClinic: { max: 10, windowSeconds: 600 },
  // Simulated checkout payments (mock mode, public page): same cap as the links that create them.
  mockCheckoutsPerClinic: { max: 10, windowSeconds: 600 },
  // Assistant questions call a paid model. Demo sandboxes are deleted after two hours, so these
  // counters live here rather than in assistant_requests, whose rows go with the sandbox.
  assistantGlobalPerDay: { max: Number(process.env.ASSISTANT_DAILY_CAP) || 300, windowSeconds: 86400 },
  assistantDemoPerDay: { max: 100, windowSeconds: 86400 },
  assistantDemoPerIp: { max: 10, windowSeconds: 3600 },
  assistantPerClinic: { max: 30, windowSeconds: 3600 },
  // "Generate now" on the monthly AI report: on top of the assistant caps above, which it also counts against.
  aiReportsPerClinic: { max: 5, windowSeconds: 3600 },
  // Collection agent runs ("Suggest reminders"). Each run also counts as one assistant question above.
  reminderRunsPerClinic: { max: 10, windowSeconds: 3600 },
  // Saving a policy document embeds its chunks. With a Voyage key that is a paid call (about 2.5k tokens for a full
  // document), so it gets its own caps; the default mock embedding is free and only the writes limit applies.
  documentEmbedsPerClinic: { max: 20, windowSeconds: 3600 },
  documentEmbedsGlobalPerDay: { max: 300, windowSeconds: 86400 },
} satisfies Record<string, Limit>;

function keyOf(parts: string[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 40);
}

/**
 * Counts one hit for `parts` in a fixed window. `ok` says whether it is within the limit and
 * `remaining` how many hits are left in this window. One atomic upsert, so parallel requests
 * cannot slip past the limit.
 */
export async function consume(parts: string[], limit: Limit, now = Date.now()) {
  const key = keyOf(parts);
  const windowMs = limit.windowSeconds * 1000;
  const rows = await db.execute<{ count: number }>(sql`
    INSERT INTO app_rate_limits (key, count, window_start) VALUES (${key}, 1, ${now})
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN app_rate_limits.window_start <= ${now - windowMs} THEN 1 ELSE app_rate_limits.count + 1 END,
      window_start = CASE WHEN app_rate_limits.window_start <= ${now - windowMs} THEN ${now}
                          ELSE app_rate_limits.window_start END
    RETURNING count`);
  const count = Number(rows[0]?.count ?? 0);
  return { ok: count <= limit.max, remaining: Math.max(0, limit.max - count) };
}

export async function hit(parts: string[], limit: Limit, now = Date.now()): Promise<boolean> {
  return (await consume(parts, limit, now)).ok;
}

/** Hits every limit (so each one counts the attempt) and returns false if any is exceeded. */
export async function hitAll(checks: [string[], Limit][]): Promise<boolean> {
  const results = await Promise.all(checks.map(([parts, limit]) => hit(parts, limit)));
  return results.every(Boolean);
}

/** Counts one paid document embedding (a save with Voyage) against the clinic's and the global daily cap. */
export async function consumeDocumentEmbedding(clinicId: string): Promise<boolean> {
  return hitAll([
    [["document-embeds", clinicId], LIMITS.documentEmbedsPerClinic],
    [["document-embeds-global"], LIMITS.documentEmbedsGlobalPerDay],
  ]);
}

/** Drops windows that ended more than a day ago (called by the daily cron). */
export async function pruneRateLimits(now = Date.now()) {
  await db.execute(sql`DELETE FROM app_rate_limits WHERE window_start < ${now - 2 * 86400_000}`);
}

/** Counts one assistant question against every cap that applies; returns the questions left. */
export async function consumeAssistantQuestion(p: { clinicId: string; isDemo: boolean; ip: string }) {
  const checks: [string[], Limit][] = [[["assistant-global"], LIMITS.assistantGlobalPerDay]];
  if (p.isDemo)
    checks.push([["assistant-demo"], LIMITS.assistantDemoPerDay], [["assistant-ip", p.ip], LIMITS.assistantDemoPerIp]);
  else checks.push([["assistant-clinic", p.clinicId], LIMITS.assistantPerClinic]);
  const results = await Promise.all(checks.map(([parts, limit]) => consume(parts, limit)));
  return { ok: results.every((r) => r.ok), remaining: Math.min(...results.map((r) => r.remaining)) };
}

/**
 * Counts one on-demand monthly report (a paid model run, several tool calls) against the per-clinic report
 * limit and every assistant cap that applies to the clinic. The daily cron counts only the global cap.
 */
export async function consumeAiReport(p: { clinicId: string; isDemo: boolean; ip: string }) {
  const checks: [string[], Limit][] = [
    [["assistant-global"], LIMITS.assistantGlobalPerDay],
    [["ai-report-clinic", p.clinicId], LIMITS.aiReportsPerClinic],
  ];
  if (p.isDemo)
    checks.push([["assistant-demo"], LIMITS.assistantDemoPerDay], [["assistant-ip", p.ip], LIMITS.assistantDemoPerIp]);
  else checks.push([["assistant-clinic", p.clinicId], LIMITS.assistantPerClinic]);
  const results = await Promise.all(checks.map(([parts, limit]) => consume(parts, limit)));
  return results.every((r) => r.ok);
}

/** One run of the collection agent: its own per-clinic cap, then the assistant's paid-model caps. */
export async function consumeReminderRun(p: { clinicId: string; isDemo: boolean; ip: string }) {
  if (!(await hit(["reminder-runs", p.clinicId], LIMITS.reminderRunsPerClinic))) return { ok: false, remaining: 0 };
  return consumeAssistantQuestion(p);
}
