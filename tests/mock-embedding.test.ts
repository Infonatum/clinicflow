import { describe, expect, it, vi } from "vitest";
import {
  EMBEDDING_DIMENSIONS,
  features,
  fnv1a,
  MOCK_EMBEDDING_MODEL,
  mockEmbedding,
  STOPWORDS,
} from "@/lib/mock-embedding";
import { embedderFromEnv, usesMockEmbedding } from "@/server/embeddings";
import fixture from "./fixtures/mock-embeddings.json";

const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

describe("mock embedding", () => {
  it("matches the fixture shared with assistant/embeddings.py", () => {
    expect(fixture.model).toBe(MOCK_EMBEDDING_MODEL);
    expect(fixture.dimensions).toBe(EMBEDDING_DIMENSIONS);
    expect([...STOPWORDS].sort()).toEqual(fixture.stopwords);
    for (const c of fixture.cases) {
      expect(features(c.text)).toEqual(c.features);
      const nonzero = mockEmbedding(c.text).flatMap((v, i) => (v !== 0 ? [[i, v]] : []));
      expect(nonzero.length).toBe(c.nonzero.length);
      nonzero.forEach(([i, v], k) => {
        expect(i).toBe(c.nonzero[k]?.[0]);
        expect(v).toBeCloseTo(c.nonzero[k]?.[1] ?? Number.NaN, 12);
      });
    }
  });

  it("hashes with 32-bit FNV-1a", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
  });

  it("is a deterministic unit vector, ignoring case, plurals and accents", () => {
    const v = mockEmbedding("Late fees apply after 30 days");
    expect(v).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(Math.sqrt(cosine(v, v))).toBeCloseTo(1, 12);
    expect(mockEmbedding("late FEE apply after 30 days")).toEqual(v);
    expect(mockEmbedding("Política de reembolso")).toEqual(mockEmbedding("politica de reembolso"));
  });

  it("gives text without words a fixed unit vector", () => {
    expect(mockEmbedding("the of and")[0]).toBe(1);
  });

  it("ranks texts that share words closer", () => {
    const q = mockEmbedding("What is our late fee?");
    const late = mockEmbedding("A late fee of $25 applies to balances unpaid 30 days after the due date.");
    const refund = mockEmbedding("Refunds and cancellations: cancel at least 24 hours ahead.");
    expect(cosine(q, late)).toBeGreaterThan(0.3);
    expect(cosine(q, refund)).toBeLessThan(0.3);
  });
});

describe("embedder provider", () => {
  it("defaults to the mock without a key", async () => {
    const e = embedderFromEnv({});
    expect([e.provider, e.model]).toEqual(["mock", MOCK_EMBEDDING_MODEL]);
    expect(await e.embed(["late fee"], "document")).toEqual([mockEmbedding("late fee")]);
    expect(embedderFromEnv({ VOYAGE_API_KEY: "k", EMBEDDING_PROVIDER: "mock" }).provider).toBe("mock");
    expect([usesMockEmbedding({}), usesMockEmbedding({ VOYAGE_API_KEY: "k" })]).toEqual([true, false]);
    expect(usesMockEmbedding({ VOYAGE_API_KEY: "k", EMBEDDING_PROVIDER: "mock" })).toBe(true);
  });

  it("uses Voyage with a key and fails closed when misconfigured", () => {
    expect(embedderFromEnv({ VOYAGE_API_KEY: "k" }).model).toBe("voyage-4");
    expect(embedderFromEnv({ VOYAGE_API_KEY: "k", VOYAGE_MODEL: "voyage-4-lite" }).model).toBe("voyage-4-lite");
    expect(() => embedderFromEnv({ EMBEDDING_PROVIDER: "voyage" })).toThrow();
    expect(() => embedderFromEnv({ EMBEDDING_PROVIDER: "other" })).toThrow();
  });

  it("calls the Voyage REST API and orders the vectors by index", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        data: [
          { index: 1, embedding: [...new Array(1023).fill(0), 1] },
          { index: 0, embedding: [1, ...new Array(1023).fill(0)] },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      const out = await embedderFromEnv({ VOYAGE_API_KEY: "secret" }).embed(["a", "b"], "document");
      expect(out[0]?.[0]).toBe(1);
      expect(out[1]?.[1023]).toBe(1);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("https://api.voyageai.com/v1/embeddings");
      expect(JSON.parse(String(init.body))).toEqual({
        input: ["a", "b"],
        model: "voyage-4",
        input_type: "document",
        output_dimension: 1024,
      });
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
