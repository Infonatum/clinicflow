import { z } from "zod";

/** The collection agent's response (assistant/reminders.py, POST /api/py/reminders), validated on the server. */
export const reminderAgentResponseSchema = z.object({
  summary: z.string().max(400),
  drafts: z
    .array(
      z.object({
        patient_id: z.string().min(1).max(200),
        patient_name: z.string(),
        overdue_cents: z.number().int().positive(),
        charge_count: z.number().int().positive(),
        oldest_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        message: z.string().trim().min(1).max(1000),
      }),
    )
    .max(50),
  dropped: z.number().int().min(0),
  tool_calls: z.array(z.object({ tool: z.string(), args: z.unknown(), error: z.boolean().optional() })),
  usage: z.object({ input_tokens: z.number().int(), output_tokens: z.number().int() }).partial().optional(),
  latency_ms: z.number().int().optional(),
  model: z.string(),
  // True when the drafts came from the scripted mock model (no ANTHROPIC_API_KEY), not from Claude.
  mock: z.boolean(),
});

export type ReminderAgentResponse = z.infer<typeof reminderAgentResponseSchema>;
