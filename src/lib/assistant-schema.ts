import { z } from "zod";

/** Client-side validation of the Python service's structured answer (assistant/schema.py). */
export const answerSchema = z.object({
  answer: z.string(),
  figures: z.array(
    z.object({
      label: z.string(),
      value: z.number().int(),
      kind: z.enum(["money", "count"]),
      source: z.object({ tool: z.string(), args_json: z.string() }),
      verified: z.boolean(),
    }),
  ),
  table: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }),
  period_start: z.string(),
  period_end: z.string(),
  confidence: z.enum(["high", "medium", "low"]),
  follow_ups: z.array(z.string()),
  // Policy-document passages the answer cites; the Python service keeps only chunks retrieved in the same run.
  sources: z.array(z.object({ title: z.string(), chunk_id: z.string() })).default([]),
});

export const assistantResponseSchema = z.object({
  answer: answerSchema,
  tool_calls: z.array(z.object({ tool: z.string(), args: z.unknown(), error: z.boolean().optional() })),
  remaining: z.number().int().optional(),
  // "demo" when policy passages were found with the mock embedding (shared words), "semantic" with Voyage.
  retrieval: z.enum(["demo", "semantic"]).nullable().optional(),
  // True when the answer came from the scripted mock model (no ANTHROPIC_API_KEY), not from Claude.
  mock: z.boolean().optional(),
});

export type AssistantResponse = z.infer<typeof assistantResponseSchema>;
