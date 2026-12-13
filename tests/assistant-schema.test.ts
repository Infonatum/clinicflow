import { describe, expect, it } from "vitest";
import { assistantResponseSchema } from "@/lib/assistant-schema";

const answer = {
  answer: "A $25 late fee applies after 30 days.",
  figures: [],
  table: { columns: [], rows: [] },
  period_start: "",
  period_end: "",
  confidence: "high",
  follow_ups: [],
};

describe("assistant response schema", () => {
  it("accepts cited sources and the retrieval label", () => {
    const r = assistantResponseSchema.parse({
      answer: { ...answer, sources: [{ title: "Payment terms and late fees", chunk_id: "c1" }] },
      tool_calls: [{ tool: "search_clinic_docs", args: { query: "late fee", limit: 4 } }],
      retrieval: "demo",
    });
    expect(r.answer.sources).toHaveLength(1);
    expect(r.retrieval).toBe("demo");
  });

  it("defaults to no sources and rejects malformed ones", () => {
    expect(assistantResponseSchema.parse({ answer, tool_calls: [] }).answer.sources).toEqual([]);
    expect(
      assistantResponseSchema.safeParse({ answer: { ...answer, sources: [{ title: "x" }] }, tool_calls: [] }).success,
    ).toBe(false);
    expect(assistantResponseSchema.safeParse({ answer, tool_calls: [], retrieval: "other" }).success).toBe(false);
  });
});
