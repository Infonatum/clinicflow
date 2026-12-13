import { describe, expect, it } from "vitest";
import { usageColumns, usageSchema } from "@/lib/ai-usage";

describe("AI usage columns", () => {
  it("maps the service's usage, cache fields included, to the table columns", () => {
    const usage = usageSchema.parse({
      input_tokens: 120,
      output_tokens: 300,
      cache_creation_input_tokens: 1500,
      cache_read_input_tokens: 4200,
      estimated_cost_micro_usd: 8640,
    });
    expect(usageColumns(usage)).toEqual({
      inputTokens: 120,
      outputTokens: 300,
      cacheCreationInputTokens: 1500,
      cacheReadInputTokens: 4200,
      estimatedCostMicroUsd: 8640,
    });
  });

  it("stores null for what an older service or the mock does not report", () => {
    expect(usageColumns(usageSchema.parse({ input_tokens: 0, output_tokens: 0 }))).toMatchObject({
      cacheReadInputTokens: null,
      estimatedCostMicroUsd: null,
    });
    expect(usageColumns(undefined).inputTokens).toBeNull();
  });

  it("rejects negative or fractional token counts", () => {
    expect(usageSchema.safeParse({ cache_read_input_tokens: -1 }).success).toBe(false);
    expect(usageSchema.safeParse({ input_tokens: 1.5 }).success).toBe(false);
  });
});
