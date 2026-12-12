import type { z } from "zod";

export type ActionResult = { ok: boolean; error?: string; fieldErrors?: Record<string, string> } | null;

export function fromZod(error: z.ZodError): ActionResult {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!fieldErrors[key]) fieldErrors[key] = issue.message.startsWith("errors.") ? issue.message : "errors.required";
  }
  return { ok: false, fieldErrors };
}

export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
}
