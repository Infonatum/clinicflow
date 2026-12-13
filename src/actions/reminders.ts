"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { localeContext } from "@/i18n/server";
import { usageColumns } from "@/lib/ai-usage";
import { hashIp } from "@/lib/assistant-token";
import { requireSession } from "@/lib/auth";
import { reminderInput } from "@/lib/validation";
import { clientIp } from "@/server/client-ip";
import * as data from "@/server/data";
import { consumeReminderRun, hit, LIMITS } from "@/server/rate-limit";
import { reminderAgentAvailable, requestReminderDrafts } from "@/server/reminder-agent";
import { type ActionResult, fromZod } from "./result";

const TOO_MANY = { ok: false, error: "errors.tooMany" } as const;

export type ReminderRunResult =
  (NonNullable<ActionResult> & { summary?: string; saved?: number; skipped?: number; mock?: boolean }) | null;

/**
 * "Suggest reminders": runs the collection agent and stores its drafts for review. Nothing is sent here.
 * Counted against the agent's per-clinic cap and the assistant's paid-model caps before the model runs.
 */
export async function suggestReminders(): Promise<ReminderRunResult> {
  const session = await requireSession();
  const { clinicId, userId, isDemo } = session;
  if (!reminderAgentAvailable()) return { ok: false, error: "assistant.unavailable" };
  const ip = clientIp(await headers());
  if (!(await consumeReminderRun({ clinicId, isDemo, ip })).ok) return { ok: false, error: "assistant.limit" };

  const { locale, today } = await localeContext();
  const clinic = await data.getClinic(clinicId);
  const res = await requestReminderDrafts({ clinicId, clinicName: clinic.name, locale, today });
  // Usage history, like the assistant's questions (no message text: drafts are stored below).
  await db.insert(schema.assistantRequests).values({
    clinicId,
    userId,
    ipHash: hashIp(ip, process.env.ASSISTANT_TOKEN_SECRET ?? ""),
    question: "[collection agent] draft payment reminders",
    toolCalls: res?.tool_calls ?? null,
    ...usageColumns(res?.usage),
    model: res?.model?.slice(0, 100) ?? null,
    latencyMs: res?.latency_ms ?? null,
  });
  if (!res) return { ok: false, error: "assistant.error" };

  let saved: Awaited<ReturnType<typeof data.saveReminderDrafts>>;
  try {
    saved = await data.saveReminderDrafts(
      clinicId,
      userId,
      today,
      res.drafts.map((d) => ({
        patientId: d.patient_id,
        overdueCents: d.overdue_cents,
        chargeCount: d.charge_count,
        oldestDueDate: d.oldest_due_date,
        message: d.message,
      })),
      { model: res.model, mock: res.mock },
    );
  } catch (e) {
    if (e instanceof data.RuleError) return { ok: false, error: e.key };
    throw e;
  }
  revalidatePath("/collections");
  return { ok: true, summary: res.summary, saved: saved.saved, skipped: saved.skippedRecent, mock: res.mock };
}

async function writer() {
  const session = await requireSession();
  return (await hit(["writes", session.clinicId], LIMITS.writesPerClinic)) ? session : null;
}

function ruleError(e: unknown): ActionResult {
  if (e instanceof data.NotFoundError) return { ok: false, error: "errors.notFound" };
  throw e;
}

/** Saves an edit to a draft (it stays a draft). */
export async function saveReminder(id: string, message: string): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const parsed = reminderInput.safeParse({ id, message });
  if (!parsed.success) return fromZod(parsed.error);
  try {
    await data.editReminder(session.clinicId, parsed.data.id, parsed.data.message);
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/collections");
  return { ok: true };
}

/** The person's approval: records the reminder as sent with this text. No email or message leaves the app. */
export async function sendReminder(id: string, message: string): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const parsed = reminderInput.safeParse({ id, message });
  if (!parsed.success) return fromZod(parsed.error);
  try {
    await data.decideReminder(session.clinicId, session.userId, parsed.data.id, "sent", parsed.data.message);
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/collections");
  return { ok: true };
}

export async function dismissReminder(id: string): Promise<ActionResult> {
  const session = await writer();
  if (!session) return TOO_MANY;
  const parsed = reminderInput.shape.id.safeParse(id);
  if (!parsed.success) return { ok: false, error: "errors.notFound" };
  try {
    await data.decideReminder(session.clinicId, session.userId, parsed.data, "dismissed");
  } catch (e) {
    return ruleError(e);
  }
  revalidatePath("/collections");
  return { ok: true };
}
