import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signAssistantToken } from "@/lib/assistant-token";

describe("assistant token", () => {
  it("matches the format verified by assistant/auth_token.py", () => {
    const secret = "x".repeat(40);
    const token = signAssistantToken({ clinic_id: "c1", locale: "en", today: "2026-12-12" }, secret);
    const [body, mac] = token.split(".");
    expect(
      createHmac("sha256", secret)
        .update(body ?? "")
        .digest("base64url"),
    ).toBe(mac);
    const claims = JSON.parse(Buffer.from(body ?? "", "base64url").toString());
    expect(Object.keys(claims)).toEqual(["clinic_id", "exp", "locale", "today"]);
  });
  it("refuses short secrets", () => {
    expect(() => signAssistantToken({ clinic_id: "c", locale: "en", today: "2026-01-01" }, "short")).toThrow();
  });
});
