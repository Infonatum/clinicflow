import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clientIp } from "@/server/client-ip";

describe("clientIp", () => {
  it("prefers the platform header and takes the first hop", () => {
    const h = new Headers({ "x-vercel-forwarded-for": "203.0.113.7", "x-forwarded-for": "198.51.100.1, 10.0.0.1" });
    expect(clientIp(h)).toBe("203.0.113.7");
    expect(clientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 10.0.0.1" }))).toBe("198.51.100.1");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});

describe.skipIf(!process.env.DATABASE_URL)("rate limit (database)", () => {
  let db: typeof import("@/db")["db"];
  let hit: typeof import("@/server/rate-limit")["hit"];
  let hitAll: typeof import("@/server/rate-limit")["hitAll"];
  const tag = `test-${crypto.randomUUID()}`;

  beforeAll(async () => {
    ({ db } = await import("@/db"));
    ({ hit, hitAll } = await import("@/server/rate-limit"));
  });

  afterAll(async () => {
    await db.execute(sql`DELETE FROM app_rate_limits`);
  });

  it("allows up to max hits per window, then refuses", async () => {
    const limit = { max: 3, windowSeconds: 60 };
    const now = Date.now();
    const results = [];
    for (let i = 0; i < 5; i++) results.push(await hit([tag, "a"], limit, now));
    expect(results).toEqual([true, true, true, false, false]);
    // A new window starts once the old one has ended.
    expect(await hit([tag, "a"], limit, now + 61_000)).toBe(true);
  });

  it("parallel hits cannot exceed the limit", async () => {
    const limit = { max: 5, windowSeconds: 60 };
    const results = await Promise.all(Array.from({ length: 20 }, () => hit([tag, "b"], limit)));
    expect(results.filter(Boolean)).toHaveLength(5);
  });

  it("hitAll fails when any limit is exceeded", async () => {
    expect(await hitAll([[[tag, "c"], { max: 1, windowSeconds: 60 }]])).toBe(true);
    expect(
      await hitAll([
        [[tag, "c"], { max: 1, windowSeconds: 60 }],
        [[tag, "d"], { max: 10, windowSeconds: 60 }],
      ]),
    ).toBe(false);
  });
});

describe.skipIf(!process.env.DATABASE_URL)("assistant caps", () => {
  it("demo questions are capped per IP whatever the sandbox", async () => {
    const { consumeAssistantQuestion, LIMITS } = await import("@/server/rate-limit");
    const ip = `198.51.100.${Math.floor(Math.random() * 250)}-${crypto.randomUUID()}`;
    const results = [];
    for (let i = 0; i <= LIMITS.assistantDemoPerIp.max; i++)
      results.push(await consumeAssistantQuestion({ clinicId: crypto.randomUUID(), isDemo: true, ip }));
    expect(results.slice(0, -1).every((r) => r.ok)).toBe(true);
    expect(results.at(-1)?.ok).toBe(false);
    expect(results.at(-2)?.remaining).toBe(0);
  });
});

describe("signup switch", () => {
  it("is closed unless SIGNUP_ENABLED is true", async () => {
    const { signupEnabled } = await import("@/lib/signup");
    expect(signupEnabled({})).toBe(false);
    expect(signupEnabled({ SIGNUP_ENABLED: "" })).toBe(false);
    expect(signupEnabled({ SIGNUP_ENABLED: "False" })).toBe(false);
    expect(signupEnabled({ SIGNUP_ENABLED: "yes" })).toBe(false);
    expect(signupEnabled({ SIGNUP_ENABLED: " True " })).toBe(true);
  });
});
