import "server-only";
import { captchaRequired, TURNSTILE_ORIGIN } from "@/lib/captcha";

type Env = Record<string, string | undefined>;

const SITEVERIFY = `${TURNSTILE_ORIGIN}/turnstile/v0/siteverify`;

/**
 * Checks a Turnstile token with Cloudflare (server side; the token alone proves nothing).
 * Returns true when the captcha is not required, false on a missing, invalid or unverifiable token.
 */
export async function verifyCaptcha(
  token: string,
  ip: string,
  env: Env = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (!captchaRequired(env)) return true;
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret || !token || token.length > 2048) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip !== "unknown") body.set("remoteip", ip);
  try {
    const res = await fetchFn(SITEVERIFY, { method: "POST", body, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return false;
    const data = (await res.json()) as { success?: unknown };
    return data.success === true;
  } catch {
    return false;
  }
}
