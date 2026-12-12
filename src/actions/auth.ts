"use server";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { DEMO_EMAIL } from "@/lib/demo";
import { passwordProblem } from "@/lib/validation";
import { type ActionResult, str } from "./result";

function authError(e: unknown): ActionResult {
  if (e instanceof APIError) {
    if (e.status === "TOO_MANY_REQUESTS") return { ok: false, error: "auth.tooMany" };
    if (e.body?.code === "USER_ALREADY_EXISTS" || e.body?.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")
      return { ok: false, error: "auth.emailTaken" };
    return { ok: false, error: "auth.invalid" };
  }
  throw e;
}

const loginSchema = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) });

export async function login(_: ActionResult, form: FormData): Promise<ActionResult> {
  const parsed = loginSchema.safeParse({
    email: str(form, "email").trim().toLowerCase(),
    password: str(form, "password"),
  });
  if (!parsed.success) return { ok: false, error: "auth.invalid" };
  try {
    await auth.api.signInEmail({ body: parsed.data, headers: await headers() });
  } catch (e) {
    return authError(e);
  }
  redirect("/dashboard");
}

export async function signup(_: ActionResult, form: FormData): Promise<ActionResult> {
  const name = str(form, "name").trim().replace(/\s+/g, " ");
  const email = str(form, "email").trim().toLowerCase();
  const password = str(form, "password");
  const fieldErrors: Record<string, string> = {};
  if (name.length < 2 || name.length > 120) fieldErrors.name = "errors.required";
  if (!z.email().max(254).safeParse(email).success) fieldErrors.email = "errors.email";
  const pw = passwordProblem(password, email);
  if (pw) fieldErrors.password = pw;
  if (email === DEMO_EMAIL) fieldErrors.email = "auth.emailTaken";
  if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };
  try {
    await auth.api.signUpEmail({ body: { name, email, password }, headers: await headers() });
  } catch (e) {
    return authError(e);
  }
  redirect("/dashboard");
}

/** "Try the demo": signs into the shared demo account. The password never reaches the browser. */
export async function loginDemo(): Promise<ActionResult> {
  const password = process.env.DEMO_USER_PASSWORD;
  if (!password) return { ok: false, error: "auth.demoUnavailable" };
  try {
    await auth.api.signInEmail({ body: { email: DEMO_EMAIL, password }, headers: await headers() });
  } catch (e) {
    const r = authError(e);
    return r?.error === "auth.tooMany" ? r : { ok: false, error: "auth.demoUnavailable" };
  }
  redirect("/dashboard");
}

export async function logout() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/");
}
