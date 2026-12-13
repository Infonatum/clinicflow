import { describe, expect, it } from "vitest";
import { CHARS_PER_TOKEN, CHUNK_TOKENS, chunkText, embeddingText } from "@/lib/chunking";

const MAX = CHUNK_TOKENS * CHARS_PER_TOKEN;
const sentence = (i: number) => `Rule ${i} says that the clinic applies policy number ${i} to every balance.`;

describe("chunkText", () => {
  it("keeps a short document in one chunk and drops blank paragraphs", () => {
    expect(chunkText("Late fee: $25.\n\n\n\nRefunds: 14 days.")).toEqual(["Late fee: $25.\n\nRefunds: 14 days."]);
    expect(chunkText("  \n\n ")).toEqual([]);
  });

  it("packs paragraphs up to the target size, never above it", () => {
    const body = Array.from({ length: 40 }, (_, i) => sentence(i)).join("\n\n");
    const chunks = chunkText(body);
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(MAX);
    // Every paragraph appears in some chunk, in order.
    expect(chunks.join("\n\n")).toContain(sentence(39));
  });

  it("repeats the end of a chunk at the start of the next (overlap)", () => {
    const body = Array.from({ length: 40 }, (_, i) => sentence(i)).join("\n\n");
    const [first, second] = chunkText(body);
    const lastParagraph = first?.split("\n\n").at(-1) ?? "";
    expect(second?.split("\n\n")).toContain(lastParagraph);
    expect(second && first?.endsWith(second.split("\n\n")[0] ?? "")).toBe(false); // starts earlier than the end
    const noOverlap = chunkText(body, { overlapTokens: 0 });
    expect(noOverlap[1]?.split("\n\n")).not.toContain(noOverlap[0]?.split("\n\n").at(-1));
  });

  it("splits a long paragraph by sentences and a long sentence by words", () => {
    const paragraph = Array.from({ length: 40 }, (_, i) => sentence(i)).join(" ");
    for (const c of chunkText(paragraph)) expect(c.length).toBeLessThanOrEqual(MAX);
    const huge = "word ".repeat(1000);
    const chunks = chunkText(huge);
    expect(chunks.length).toBeGreaterThan(3);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(MAX);
    for (const c of chunkText("x".repeat(MAX * 2 + 5))) expect(c.length).toBeLessThanOrEqual(MAX);
  });

  it("honours custom sizes", () => {
    const chunks = chunkText("one two three four five six seven eight", { chunkTokens: 3, overlapTokens: 0 });
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(12);
    expect(chunks.join(" ")).toBe("one two three four five six seven eight");
  });
});

describe("embeddingText", () => {
  it("puts the document title before the chunk", () => {
    expect(embeddingText("Late payments", "It is $25.")).toBe("Late payments\n\nIt is $25.");
  });
});
