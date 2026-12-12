import { and, count, eq, gte } from "drizzle-orm";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { localeContext } from "@/i18n/server";
import { assistantResponseSchema } from "@/lib/assistant-schema";
import { hashIp, signAssistantToken } from "@/lib/assistant-token";
import { auth } from "@/lib/auth";
import { siteUrl } from "@/lib/site-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const LIMITS = { demoPerIpHour: 10, demoPerDay: 50, accountPerHour: 30 };
const body = z.object({ question: z.string().trim().min(2).max(500) });

export async function POST(req: Request) {
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  const clinicId = (session?.user as { clinicId?: string } | undefined)?.clinicId;
  if (!session || !clinicId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const secret = process.env.ASSISTANT_TOKEN_SECRET;
  const base = process.env.ASSISTANT_URL ?? siteUrl();
  if (!secret || !base || !process.env.ANTHROPIC_API_KEY)
    return NextResponse.json({ error: "assistant.unavailable" }, { status: 503 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "errors.required" }, { status: 400 });

  const clinic = await db.query.clinics.findFirst({
    where: eq(schema.clinics.id, clinicId),
    columns: { isDemo: true },
  });
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
  const ipHash = hashIp(ip, secret);
  const hourAgo = new Date(Date.now() - 3600_000);
  const dayAgo = new Date(Date.now() - 86400_000);
  const countWhere = async (...conds: Parameters<typeof and>) =>
    (
      await db
        .select({ n: count() })
        .from(schema.assistantRequests)
        .where(and(...conds))
    )[0]?.n ?? 0;

  let remaining: number;
  const ar = schema.assistantRequests;
  if (clinic?.isDemo) {
    const [perIp, perDay] = await Promise.all([
      countWhere(eq(ar.clinicId, clinicId), eq(ar.ipHash, ipHash), gte(ar.createdAt, hourAgo)),
      countWhere(eq(ar.clinicId, clinicId), gte(ar.createdAt, dayAgo)),
    ]);
    remaining = Math.min(LIMITS.demoPerIpHour - perIp, LIMITS.demoPerDay - perDay);
  } else {
    remaining = LIMITS.accountPerHour - (await countWhere(eq(ar.clinicId, clinicId), gte(ar.createdAt, hourAgo)));
  }
  if (remaining <= 0) return NextResponse.json({ error: "assistant.limit" }, { status: 429 });

  // Count the attempt before calling the model so parallel requests cannot bypass the limit.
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

  const usage = (data?.usage ?? {}) as { input_tokens?: number; output_tokens?: number };
  if (row)
    await db
      .update(ar)
      .set({
        answer: valid.data.answer,
        toolCalls: valid.data.tool_calls,
        inputTokens: usage.input_tokens ?? null,
        outputTokens: usage.output_tokens ?? null,
        latencyMs: typeof data?.latency_ms === "number" ? data.latency_ms : null,
      })
      .where(eq(ar.id, row.id));

  return NextResponse.json({ ...valid.data, remaining: remaining - 1 });
}
