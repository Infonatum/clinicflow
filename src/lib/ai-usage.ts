import { z } from "zod";

// The columns are Postgres integers: reject what would fail the insert after the answer was produced.
const tokens = z.number().int().min(0).max(2_147_483_647);

/** The `usage` object the Python service returns with every model run (assistant/agent.py `Result.usage`). */
export const usageSchema = z
  .object({
    input_tokens: tokens, // uncached input only
    output_tokens: tokens,
    cache_creation_input_tokens: tokens,
    cache_read_input_tokens: tokens,
    estimated_cost_micro_usd: tokens, // integer micro-dollars, from assistant/pricing.py
  })
  .partial();

/** The router's choice for a question (assistant/router.py); absent when routing is off or the mock answers. */
export const routeSchema = z.enum(["simple", "complex", "escalated"]);

export type AiUsage = z.infer<typeof usageSchema>;

/** The usage columns shared by assistant_requests and ai_reports (null when the service did not report one). */
export function usageColumns(usage: AiUsage | undefined) {
  return {
    inputTokens: usage?.input_tokens ?? null,
    outputTokens: usage?.output_tokens ?? null,
    cacheCreationInputTokens: usage?.cache_creation_input_tokens ?? null,
    cacheReadInputTokens: usage?.cache_read_input_tokens ?? null,
    estimatedCostMicroUsd: usage?.estimated_cost_micro_usd ?? null,
  };
}
