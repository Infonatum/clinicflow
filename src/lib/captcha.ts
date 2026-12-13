import { signupEnabled } from "./signup";

type Env = Record<string, string | undefined>;

/** Cloudflare Turnstile, loaded only on the sign-up page and only when real sign-up is on. */
export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
export const TURNSTILE_SCRIPT = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
/** The hidden field Turnstile adds to the form it is rendered in. */
export const TURNSTILE_FIELD = "cf-turnstile-response";

/** The public site key, or undefined when the widget should not render (demo-only or no key). */
export function captchaSiteKey(env: Env = process.env): string | undefined {
  if (!signupEnabled(env)) return undefined;
  return env.TURNSTILE_SITE_KEY?.trim() || undefined;
}

/**
 * Whether sign-up must pass the captcha. It fails closed in production: real sign-up without a
 * Turnstile secret is refused rather than left open. Local development without keys skips it.
 */
export function captchaRequired(env: Env = process.env): boolean {
  if (!signupEnabled(env)) return false;
  return Boolean(env.TURNSTILE_SECRET_KEY?.trim()) || env.NODE_ENV === "production";
}
