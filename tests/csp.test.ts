import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "@/proxy";

describe("content security policy", () => {
  it("allows only nonce'd scripts and blocks framing, plugins and foreign forms in production", () => {
    const csp = contentSecurityPolicy("abc123", false);
    expect(csp).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    for (const d of ["object-src 'none'", "frame-ancestors 'none'", "form-action 'self'", "base-uri 'self'"])
      expect(csp).toContain(d);
  });

  it("allows eval only in development (React debugging)", () => {
    expect(contentSecurityPolicy("n", true)).toContain("'unsafe-eval'");
  });
});
