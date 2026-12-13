import { describe, expect, it } from "vitest";
import { figureSourceHref, isReportMonth, previousMonth, reportResponseSchema } from "@/lib/ai-report";

describe("monthly AI report helpers", () => {
  it("previousMonth is the last complete month", () => {
    expect(previousMonth("2026-12-10")).toBe("2026-11");
    expect(previousMonth("2026-01-01")).toBe("2025-12");
    expect(previousMonth("2024-03-31")).toBe("2024-02");
  });

  it("accepts months up to the current one only", () => {
    expect(isReportMonth("2026-12", "2026-12-10")).toBe(true);
    expect(isReportMonth("2025-01", "2026-12-10")).toBe(true);
    for (const bad of ["2027-01", "2026-13", "2026-00", "1999-12", "2026-1", "", "2026-11-01"])
      expect(isReportMonth(bad, "2026-12-10")).toBe(false);
  });

  it("links figures to where their numbers are shown in the app", () => {
    expect(figureSourceHref("get_financial_summary", '{"period":"month","date":"2026-11-01"}')).toBe(
      "/reports?period=month&date=2026-11",
    );
    expect(figureSourceHref("get_financial_summary", '{"period":"year","date":"2025-01-01"}')).toBe(
      "/reports?period=year&date=2025",
    );
    expect(figureSourceHref("list_pending_charges", '{"overdue_only":true}')).toBe("/dashboard#outstanding");
    // Model-written arguments never become an arbitrary link.
    expect(figureSourceHref("get_financial_summary", '{"date":"javascript:alert(1)"}')).toBeNull();
    expect(figureSourceHref("get_financial_summary", "not json")).toBeNull();
    expect(figureSourceHref("find_patients", "{}")).toBeNull();
  });

  it("validates the service response before it is stored", () => {
    const figure = { label: "Income", value: 100, kind: "money", source: { tool: "t", args_json: "{}" } };
    const ok = {
      report: {
        summary: "s",
        highlights: [],
        figures: [{ ...figure, verified: true }],
        period_start: "2026-11-01",
        period_end: "2026-11-30",
        confidence: "high",
      },
      tool_calls: [],
      model: "mock",
      mock: true,
    };
    expect(reportResponseSchema.safeParse(ok).success).toBe(true);
    expect(reportResponseSchema.safeParse({ ...ok, report: { ...ok.report, summary: "" } }).success).toBe(false);
    expect(
      reportResponseSchema.safeParse({ ...ok, report: { ...ok.report, figures: [{ ...figure, value: 1.5 }] } }).success,
    ).toBe(false);
  });
});

// Integration tests: need a migrated Postgres (DATABASE_URL). Skipped when not configured.
describe.skipIf(!process.env.DATABASE_URL)("monthly AI reports (database)", () => {
  const report = {
    summary: "Clinic A only",
    highlights: ["A"],
    figures: [],
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    confidence: "high" as const,
  };
  const values = (summary: string) => ({
    month: "2026-11",
    locale: "en" as const,
    periodEnd: "2026-11-30",
    report: { ...report, summary },
    toolCalls: [],
    model: "mock",
    mock: true,
    trigger: "manual" as const,
    createdBy: null,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 1,
  });

  it("clinic B cannot read clinic A's report, and saving its own leaves A's untouched", async () => {
    const { db, schema } = await import("@/db");
    const data = await import("@/server/data");
    const { eq, inArray } = await import("drizzle-orm");
    const rows = await db
      .insert(schema.clinics)
      .values([{ name: "Report A" }, { name: "Report B" }])
      .returning();
    const a = rows[0]?.id ?? "";
    const b = rows[1]?.id ?? "";
    try {
      await data.saveAiReport(a, values("Clinic A only"));
      expect(await data.getAiReport(b, "2026-11", "en")).toBeNull();
      expect(await data.latestAiReport(b, "en")).toBeNull();
      expect(await data.listAiReportMonths(b, "en")).toEqual([]);

      await data.saveAiReport(b, values("Clinic B"));
      expect((await data.getAiReport(a, "2026-11", "en"))?.report.summary).toBe("Clinic A only");
      // Generating again replaces the clinic's own report for that month and language.
      await data.saveAiReport(a, values("Clinic A again"));
      expect((await data.latestAiReport(a, "en"))?.report.summary).toBe("Clinic A again");
      expect(await data.listAiReportMonths(a, "en")).toEqual(["2026-11"]);
      expect(await data.getAiReport(a, "2026-11", "pt")).toBeNull();
    } finally {
      await db.delete(schema.clinics).where(inArray(schema.clinics.id, [a, b]));
      expect(await db.select().from(schema.aiReports).where(eq(schema.aiReports.clinicId, a))).toHaveLength(0);
    }
  });

  it("on-demand reports are capped per clinic and per demo IP", async () => {
    const { consumeAiReport, LIMITS } = await import("@/server/rate-limit");
    const clinicId = crypto.randomUUID();
    const results = [];
    for (let i = 0; i <= LIMITS.aiReportsPerClinic.max; i++)
      results.push(await consumeAiReport({ clinicId, isDemo: false, ip: "x" }));
    expect(results.slice(0, -1).every(Boolean)).toBe(true);
    expect(results.at(-1)).toBe(false);

    // Demo visitors share the assistant's per-IP cap, whatever the sandbox.
    const ip = `203.0.113.9-${crypto.randomUUID()}`;
    const demo = [];
    for (let i = 0; i <= LIMITS.assistantDemoPerIp.max; i++)
      demo.push(await consumeAiReport({ clinicId: crypto.randomUUID(), isDemo: true, ip }));
    expect(demo.at(-1)).toBe(false);
  });
});
