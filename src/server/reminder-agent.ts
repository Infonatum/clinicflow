import "server-only";
import { signAssistantToken } from "@/lib/assistant-token";
import { type ReminderAgentResponse, reminderAgentResponseSchema } from "@/lib/reminders-schema";
import { siteUrl } from "@/lib/site-url";

/** True when the Python service can answer: a token secret, a URL, and either a key or the mock model. */
export function reminderAgentAvailable(): boolean {
  const modelOff = !process.env.ANTHROPIC_API_KEY && process.env.ASSISTANT_MOCK?.toLowerCase() === "false";
  return Boolean(process.env.ASSISTANT_TOKEN_SECRET && (process.env.ASSISTANT_URL ?? siteUrl()) && !modelOff);
}

/**
 * Asks the collection agent (assistant/reminders.py) for reminder drafts. The clinic comes from the signed
 * token, never from the request body; the agent reads through the read-only role and writes nothing.
 */
export async function requestReminderDrafts(p: {
  clinicId: string;
  clinicName: string;
  locale: string;
  today: string;
}): Promise<ReminderAgentResponse | null> {
  const secret = process.env.ASSISTANT_TOKEN_SECRET;
  const base = process.env.ASSISTANT_URL ?? siteUrl();
  if (!secret || !base) return null;
  const token = signAssistantToken({ clinic_id: p.clinicId, locale: p.locale, today: p.today }, secret);
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/api/py/reminders`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-assistant-token": token },
      body: JSON.stringify({ clinic_name: p.clinicName.slice(0, 120) }),
      signal: AbortSignal.timeout(55_000),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const parsed = reminderAgentResponseSchema.safeParse(await res.json().catch(() => null));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
