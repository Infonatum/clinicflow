/**
 * The client's IP address, for rate limits.
 * On Vercel, `x-vercel-forwarded-for` is set by the platform and cannot be spoofed by the client
 * (Vercel also overwrites `x-forwarded-for`). Elsewhere (local dev) the first `x-forwarded-for` hop is used.
 */
export function clientIp(h: Pick<Headers, "get">): string {
  for (const name of ["x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"]) {
    const value = h.get(name)?.split(",")[0]?.trim();
    if (value) return value.slice(0, 64);
  }
  return "unknown";
}

/** Headers Better Auth reads the client IP from (in order). */
export const IP_HEADERS = ["x-vercel-forwarded-for", "x-forwarded-for"];
