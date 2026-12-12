import { describe, expect, it } from "vitest";
import { extraOrigins, siteUrl } from "@/lib/site-url";

describe("siteUrl", () => {
  it("prefers BETTER_AUTH_URL and trims the trailing slash", () => {
    expect(siteUrl({ BETTER_AUTH_URL: "https://clinicflow.example/", VERCEL_URL: "x.vercel.app" })).toBe(
      "https://clinicflow.example",
    );
  });
  it("uses the production domain on production deployments", () => {
    const env = {
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "clinicflow.vercel.app",
      VERCEL_URL: "clinicflow-abc.vercel.app",
    };
    expect(siteUrl(env)).toBe("https://clinicflow.vercel.app");
  });
  it("uses the deployment URL on previews and nothing locally", () => {
    expect(siteUrl({ VERCEL_ENV: "preview", VERCEL_URL: "clinicflow-git-x.vercel.app" })).toBe(
      "https://clinicflow-git-x.vercel.app",
    );
    expect(siteUrl({})).toBeUndefined();
  });
  it("lists the deployment's other origins", () => {
    expect(extraOrigins({ VERCEL_URL: "a.vercel.app", VERCEL_BRANCH_URL: "b.vercel.app" })).toEqual([
      "https://a.vercel.app",
      "https://b.vercel.app",
    ]);
  });
});
