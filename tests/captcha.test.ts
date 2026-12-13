import { describe, expect, it, vi } from "vitest";
import { captchaRequired, captchaSiteKey } from "@/lib/captcha";
import { blocksPasswordSignIn } from "@/lib/signup";
import { verifyCaptcha } from "@/server/captcha";

const OPEN = { SIGNUP_ENABLED: "true", TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };

function reply(body: unknown, ok = true) {
  return vi.fn(async () => ({ ok, json: async () => body }) as Response);
}

describe("captcha switch", () => {
  it("renders the widget only when real sign-up is on and a site key is set", () => {
    expect(captchaSiteKey(OPEN)).toBe("site");
    expect(captchaSiteKey({ ...OPEN, SIGNUP_ENABLED: "false" })).toBeUndefined();
    expect(captchaSiteKey({ SIGNUP_ENABLED: "true" })).toBeUndefined();
  });

  it("is required with a secret, and in production even without one (fails closed)", () => {
    expect(captchaRequired(OPEN)).toBe(true);
    expect(captchaRequired({ SIGNUP_ENABLED: "true", NODE_ENV: "production" })).toBe(true);
    expect(captchaRequired({ SIGNUP_ENABLED: "true", NODE_ENV: "development" })).toBe(false);
    expect(captchaRequired({ ...OPEN, SIGNUP_ENABLED: undefined })).toBe(false);
  });
});

describe("verifyCaptcha", () => {
  it("accepts only a token Cloudflare confirms", async () => {
    const ok = reply({ success: true });
    expect(await verifyCaptcha("tok", "1.2.3.4", OPEN, ok)).toBe(true);
    const sent = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(sent[0]).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const body = sent[1].body as URLSearchParams;
    expect(body.get("secret")).toBe("secret");
    expect(body.get("response")).toBe("tok");
    expect(body.get("remoteip")).toBe("1.2.3.4");
    expect(await verifyCaptcha("tok", "ip", OPEN, reply({ success: false }))).toBe(false);
    expect(await verifyCaptcha("tok", "ip", OPEN, reply({ success: "true" }))).toBe(false);
    expect(await verifyCaptcha("tok", "ip", OPEN, reply({}, false))).toBe(false);
  });

  it("rejects a missing token or secret without calling Cloudflare, and survives network errors", async () => {
    const f = reply({ success: true });
    expect(await verifyCaptcha("", "ip", OPEN, f)).toBe(false);
    expect(await verifyCaptcha("tok", "ip", { SIGNUP_ENABLED: "true", NODE_ENV: "production" }, f)).toBe(false);
    expect(f).not.toHaveBeenCalled();
    const down = vi.fn(async () => {
      throw new Error("network");
    });
    expect(await verifyCaptcha("tok", "ip", OPEN, down)).toBe(false);
  });

  it("is skipped when not required", async () => {
    const f = reply({ success: false });
    expect(await verifyCaptcha("", "ip", { SIGNUP_ENABLED: "false" }, f)).toBe(true);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("password sign-in route", () => {
  it("is closed in a demo-only deployment, whatever the spelling", () => {
    for (const p of ["/api/auth/sign-in/email", "/api/auth/sign-in/email/", "/api/auth/Sign-In/Email"])
      expect(blocksPasswordSignIn(p, {})).toBe(true);
    expect(blocksPasswordSignIn("/api/auth/sign-out", {})).toBe(false);
    expect(blocksPasswordSignIn("/api/auth/sign-in/email", { SIGNUP_ENABLED: "true" })).toBe(false);
  });
});
