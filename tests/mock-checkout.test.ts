import { describe, expect, it } from "vitest";
import { newMockSessionId, parseMockSessionId, paymentsMode } from "@/lib/mock-checkout";

describe("payments mode", () => {
  it("uses Stripe whenever a key is set, even if the mock flag says otherwise", () => {
    expect(paymentsMode({ STRIPE_SECRET_KEY: "sk_test_x" })).toBe("stripe");
    expect(paymentsMode({ STRIPE_SECRET_KEY: "sk_test_x", STRIPE_MOCK: "true" })).toBe("stripe");
  });

  it("falls back to the mock without a key, unless it is turned off", () => {
    expect(paymentsMode({})).toBe("mock");
    expect(paymentsMode({ STRIPE_SECRET_KEY: "" })).toBe("mock");
    expect(paymentsMode({ STRIPE_MOCK: "false" })).toBe("off");
  });
});

describe("mock checkout session ids", () => {
  it("round-trips locale and amount and is unguessable", () => {
    const a = newMockSessionId("pt", 12_345);
    const b = newMockSessionId("pt", 12_345);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^cs_mock_pt_12345_[0-9a-f]{32}$/);
    expect(parseMockSessionId(a)).toEqual({ locale: "pt", amountCents: 12_345 });
  });

  it("rejects anything else", () => {
    const id = newMockSessionId("en", 5000);
    for (const bad of [
      "cs_test_abc",
      id.replace("_en_", "_fr_"),
      id.replace("_5000_", "_0_"),
      id.replace("_5000_", "_-5_"),
      `${id}0`,
      id.slice(0, -1),
      `../${id}`,
    ])
      expect(parseMockSessionId(bad)).toBeNull();
    expect(() => newMockSessionId("en", 0)).toThrow();
    expect(() => newMockSessionId("en", 1.5)).toThrow();
  });
});
