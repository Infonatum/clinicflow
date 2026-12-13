import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { localeContext } from "@/i18n/server";
import { usageColumns, usageSchema } from "@/lib/ai-usage";
import { assistantResponseSchema } from "@/lib/assistant-schema";
import { hashIp, signAssistantToken } from "@/lib/assistant-token";
import { auth } from "@/lib/auth";
import { siteUrl } from "@/lib/site-url";
import { clientIp } from "@/server/client-ip";
import { consumeAssistantQuestion } from "@/server/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const body = z.object({ question: z.string().trim().min(2).max(500) });

export async function POST(req: Request) {
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  const clinicId = (session?.user as { clinicId?: string } | undefined)?.clinicId;
  if (!session || !clinicId) return NextResponse.json({ error: "assistant.signedOut" }, { status: 401 });

  const secret = process.env.ASSISTANT_TOKEN_SECRET;
  const base = process.env.ASSISTANT_URL ?? siteUrl();
  // Without ANTHROPIC_API_KEY the Python service answers with its scripted mock model, unless it is turned off.
  const modelOff = !process.env.ANTHROPIC_API_KEY && process.env.ASSISTANT_MOCK?.toLowerCase() === "false";
  if (!secret || !base || modelOff) return NextResponse.json({ error: "assistant.unavailable" }, { status: 503 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "errors.required" }, { status: 400 });

  const clinic = await db.query.clinics.findFirst({
    where: eq(schema.clinics.id, clinicId),
    columns: { isDemo: true },
  });
  const ip = clientIp(h);
  const ipHash = hashIp(ip, secret);
  // Counted before calling the model, so parallel requests cannot bypass the caps.
  const { ok, remaining } = await consumeAssistantQuestion({ clinicId, isDemo: Boolean(clinic?.isDemo), ip });
  if (!ok) return NextResponse.json({ error: "assistant.limit" }, { status: 429 });

  // Logged for the usage history (question, answer, tokens).
  const ar = schema.assistantRequests;
  const [row] = await db
    .insert(ar)
    .values({ clinicId, userId: session.user.id, ipHash, question: parsed.data.question })
    .returning({ id: ar.id });

  const { locale, today } = await localeContext();
  const token = signAssistantToken({ clinic_id: clinicId, locale, today }, secret);
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/$/, "")}/api/py/assistant`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-assistant-token": token },
      body: JSON.stringify({ question: parsed.data.question }),
      signal: AbortSignal.timeout(55_000),
      cache: "no-store",
    });
  } catch {
    return NextResponse.json({ error: "assistant.error" }, { status: 502 });
  }
  if (!res.ok) return NextResponse.json({ error: "assistant.error" }, { status: 502 });
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const valid = assistantResponseSchema.safeParse(data);
  if (!valid.success) return NextResponse.json({ error: "assistant.error" }, { status: 502 });

  const usage = usageSchema.safeParse(data?.usage);
  if (row)
    await db
      .update(ar)
      .set({
        answer: valid.data.answer,
        toolCalls: valid.data.tool_calls,
        ...usageColumns(usage.success ? usage.data : undefined),
        model: typeof data?.model === "string" ? data.model.slice(0, 100) : null,
        route: typeof data?.route === "string" ? data.route.slice(0, 20) : null,
        latencyMs: typeof data?.latency_ms === "number" ? data.latency_ms : null,
      })
      .where(eq(ar.id, row.id));

  return NextResponse.json({ ...valid.data, remaining });
}
