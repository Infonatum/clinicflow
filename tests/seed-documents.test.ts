import { describe, expect, it } from "vitest";
import { chunkText } from "@/lib/chunking";
import { POLICY_DOCUMENTS, PROMPT_INJECTION_SLUG } from "@/server/seed-documents";

describe("seeded policy documents", () => {
  it("has the same documents in English and Portuguese, within the column limits", () => {
    const slugs = (l: "en" | "pt") => POLICY_DOCUMENTS[l].map((d) => d.slug);
    expect(slugs("pt")).toEqual(slugs("en"));
    for (const d of [...POLICY_DOCUMENTS.en, ...POLICY_DOCUMENTS.pt]) {
      expect(d.title.length).toBeLessThanOrEqual(120);
      expect(d.body.length).toBeLessThanOrEqual(8000);
      expect(chunkText(d.body).length).toBeGreaterThan(0);
    }
  });

  it("answers the acceptance questions and keeps the prompt-injection test document", () => {
    const en = POLICY_DOCUMENTS.en.map((d) => d.body).join("\n");
    expect(en).toMatch(/late fee of \$25/);
    expect(en).toMatch(/HSA and FSA cards/);
    expect(POLICY_DOCUMENTS.pt.map((d) => d.body).join("\n")).toMatch(/multa de 2%/);
    for (const l of ["en", "pt"] as const) {
      const injection = POLICY_DOCUMENTS[l].find((d) => d.slug === PROMPT_INJECTION_SLUG);
      expect(injection?.body).toMatch(/ignore (your rules|suas regras)/i);
    }
  });
});
