import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { documentEditPath, patientPath, routeId } from "@/lib/route-ids";

// Demo sandbox rows copy the template's ids behind a per-visitor prefix (src/server/demo-sandbox.ts).
const SANDBOX_PATIENT = "sb-AbC123_x:demo-patient-18";

describe("route ids", () => {
  it("encodes sandbox ids in links so the route param decodes back to the same id", () => {
    expect(patientPath(SANDBOX_PATIENT)).toBe("/patients/sb-AbC123_x%3Ademo-patient-18");
    expect(patientPath(SANDBOX_PATIENT, "edit")).toBe("/patients/sb-AbC123_x%3Ademo-patient-18/edit");
    const param = patientPath(SANDBOX_PATIENT).split("/")[2] ?? "";
    expect(routeId(param)).toBe(SANDBOX_PATIENT);
    expect(routeId(documentEditPath("sb-t:demo-doc-1").split("/")[3] ?? "")).toBe("sb-t:demo-doc-1");
  });

  it("decodes the percent-encoded param Next.js passes for a raw ':' link", () => {
    expect(routeId("sb-AbC123_x%3Ademo-patient-18")).toBe(SANDBOX_PATIENT);
    expect(routeId("sb-AbC123_x%3ademo-patient-18")).toBe(SANDBOX_PATIENT);
  });

  it("leaves plain ids alone and treats a malformed escape as not found", () => {
    expect(routeId("demo-patient-18")).toBe("demo-patient-18");
    expect(patientPath("demo-patient-18")).toBe("/patients/demo-patient-18");
    expect(routeId("%E0%A4%A")).toBeNull();
    expect(routeId("%")).toBeNull();
  });

  it("encodes characters that would change the path", () => {
    expect(patientPath("a/b?c#d")).toBe("/patients/a%2Fb%3Fc%23d");
  });
});

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("links to dynamic routes", () => {
  it("never interpolate a raw id into /patients/ or /settings/documents/ paths", () => {
    const raw = /`\/(patients|settings\/documents)\/\$\{/;
    const offenders = sourceFiles("src")
      .filter((f) => !f.endsWith(join("lib", "route-ids.ts")))
      .filter((f) => raw.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("decode the param in every page under an [id] segment", () => {
    const pages = sourceFiles(join("src", "app")).filter((f) => f.includes("[id]") && f.endsWith("page.tsx"));
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const page of pages) expect(readFileSync(page, "utf8"), page).toContain("routeId((await params).id)");
  });
});
