"use server";

import { APIError } from "better-auth/api";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { currentLocale } from "@/i18n/server";
import { auth, requireSession } from "@/lib/auth";
import { TURNSTILE_FIELD } from "@/lib/captcha";
import { signupEnabled } from "@/lib/signup";
import { passwordProblem } from "@/lib/validation";
import { verifyCaptcha } from "@/server/captcha";
import { clientIp } from "@/server/client-ip";
import { createSandbox, isReservedDemoEmail, SandboxError } from "@/server/demo-sandbox";
import { hitAll, LIMITS } from "@/server/rate-limit";
import { type ActionResult, fromZod, str } from "./result";

const TOO_MANY: ActionResult = { ok: false, error: "auth.tooMany" };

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
  // Demo-only deployment: the form never calls this, and a direct call touches nothing.
  if (!signupEnabled()) return { ok: false, error: "auth.demoOnly" };
  const parsed = loginSchema.safeParse({
    email: str(form, "email").trim().toLowerCase(),
    password: str(form, "password"),
  });
  if (!parsed.success) return { ok: false, error: "auth.invalid" };
  // Better Auth does not rate-limit server-side auth.api calls, so the action limits itself.
  const h = await headers();
  const ip = clientIp(h);
  const allowed = await hitAll([
    [["login-ip", ip], LIMITS.loginPerIp],
    [["login-email", parsed.data.email], LIMITS.loginPerEmail],
  ]);
  if (!allowed) return TOO_MANY;
  try {
    await auth.api.signInEmail({ body: parsed.data, headers: h });
  } catch (e) {
    return authError(e);
  }
  redirect("/dashboard");
}

export async function signup(_: ActionResult, form: FormData): Promise<ActionResult> {
  if (!signupEnabled()) return { ok: false, error: "auth.demoOnly" };
  const name = str(form, "name").trim().replace(/\s+/g, " ");
  const email = str(form, "email").trim().toLowerCase();
  const password = str(form, "password");
  const fieldErrors: Record<string, string> = {};
  if (name.length < 2 || name.length > 120) fieldErrors.name = name ? "errors.clinicName" : "errors.required";
  if (!z.email().max(254).safeParse(email).success) fieldErrors.email = "errors.email";
  const pw = passwordProblem(password, email);
  if (pw) fieldErrors.password = pw;
  if (isReservedDemoEmail(email)) fieldErrors.email = "auth.emailTaken";
  if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };
  const h = await headers();
  const ip = clientIp(h);
  const allowed = await hitAll([
    [["signup-ip", ip], LIMITS.signupPerIp],
    [["signup-global"], LIMITS.signupGlobal],
  ]);
  if (!allowed) return TOO_MANY;
  if (!(await verifyCaptcha(str(form, TURNSTILE_FIELD), ip))) return { ok: false, error: "auth.captchaFailed" };
  try {
    await auth.api.signUpEmail({ body: { name, email, password }, headers: h });
  } catch (e) {
    return authError(e);
  }
  redirect("/dashboard");
}

/**
 * "Try the demo": creates a private copy of the demo clinic for this visitor, in the current language
 * (English → US clinic, Portuguese → Brazilian clinic), and signs into it. The copy is deleted after
 * two hours, so nothing a visitor changes reaches anyone else.
 */
export async function loginDemo(): Promise<ActionResult> {
  const h = await headers();
  if (!(await hitAll([[["demo-ip", clientIp(h)], LIMITS.demoPerIp]]))) return TOO_MANY;
  try {
    const { email, password } = await createSandbox(await currentLocale());
    await auth.api.signInEmail({ body: { email, password }, headers: h });
  } catch (e) {
    if (e instanceof SandboxError) return { ok: false, error: e.key };
    const r = e instanceof APIError ? authError(e) : null;
    return r?.error === "auth.tooMany" ? r : { ok: false, error: "auth.demoUnavailable" };
  }
  redirect("/dashboard");
}

export async function logout() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/");
}

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "errors.required").max(128, "errors.tooLong"),
  newPassword: z.string().min(1, "errors.required").max(128, "errors.tooLong"),
  confirmPassword: z.string().min(1, "errors.required").max(128, "errors.tooLong"),
});

/** Changes the signed-in user's password and signs out their other sessions. Blocked for the demo. */
export async function changePassword(_: ActionResult, form: FormData): Promise<ActionResult> {
  const session = await requireSession();
  if (session.isDemo) return { ok: false, error: "settings.demoPassword" };
  const parsed = changePasswordSchema.safeParse({
    currentPassword: str(form, "currentPassword"),
    newPassword: str(form, "newPassword"),
    confirmPassword: str(form, "confirmPassword"),
  });
  if (!parsed.success) return fromZod(parsed.error);
  const { currentPassword, newPassword, confirmPassword } = parsed.data;
  const fieldErrors: Record<string, string> = {};
  const pw = passwordProblem(newPassword, session.email);
  if (pw) fieldErrors.newPassword = pw;
  else if (newPassword === currentPassword) fieldErrors.newPassword = "settings.samePassword";
  if (confirmPassword !== newPassword) fieldErrors.confirmPassword = "settings.passwordMismatch";
  if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };
  // Guards the current-password check against guessing from a stolen session.
  if (!(await hitAll([[["password-change", session.userId], LIMITS.passwordChangePerUser]]))) return TOO_MANY;
  try {
    const h = await headers();
    // Revoke the other sessions separately: changePassword's own revokeOtherSessions rotates the
    // current session token too, which signs this browser out mid-request.
    await auth.api.changePassword({ body: { currentPassword, newPassword }, headers: h });
    await auth.api.revokeOtherSessions({ headers: h });
  } catch (e) {
    if (e instanceof APIError && e.status !== "TOO_MANY_REQUESTS")
      return { ok: false, fieldErrors: { currentPassword: "settings.wrongPassword" } };
    return authError(e);
  }
  return { ok: true };
}
