import { type NextRequest, NextResponse } from "next/server";
import { captchaSiteKey, TURNSTILE_ORIGIN } from "@/lib/captcha";

/**
 * Content-Security-Policy with a fresh nonce per request. Next.js reads the nonce from the request's
 * CSP header and adds it to its own scripts and styles; anything injected without it is blocked.
 * Pages are rendered per request (the root layout reads the locale cookie), so the nonce is always fresh.
 */
export function contentSecurityPolicy(nonce: string, dev = process.env.NODE_ENV === "development", captcha = false) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // React `style` props become style attributes, which nonces cannot cover.
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    "connect-src 'self'",
    // Turnstile's iframe, only on the sign-up page and only when real sign-up and the captcha are on.
    // Its script needs no host here: it loads with the nonce, and 'strict-dynamic' trusts what it loads.
    `frame-src ${captcha ? TURNSTILE_ORIGIN : "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const captcha = request.nextUrl.pathname === "/signup" && Boolean(captchaSiteKey());
  const csp = contentSecurityPolicy(nonce, undefined, captcha);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      // Pages only: API routes, static files and prefetches need no CSP.
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
