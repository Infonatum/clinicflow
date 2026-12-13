/**
 * Embeds policy-document chunks when they are saved (seed, sandbox copy, Settings). The assistant embeds questions
 * with the same provider and model in assistant/embeddings.py; see that module for how retrieval uses the vectors.
 *
 * Provider: EMBEDDING_PROVIDER (mock | voyage). By default "voyage" when VOYAGE_API_KEY is set, otherwise "mock" (the
 * demo's path: src/lib/mock-embedding.ts). VOYAGE_MODEL defaults to voyage-4. No SDK: one REST call.
 * Not marked server-only because the seed script (tsx) imports it; it is never imported by client components.
 */
import { EMBEDDING_DIMENSIONS, MOCK_EMBEDDING_MODEL, mockEmbedding } from "@/lib/mock-embedding";

export const DEFAULT_VOYAGE_MODEL = "voyage-4";
const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";
// Voyage accepts up to 1,000 texts per request; documents here have a handful of chunks.
const BATCH = 128;

export type Embedder = {
  provider: "mock" | "voyage";
  /** Stored in clinic_document_chunks.embedding_model; a query is only compared with chunks of the same model. */
  model: string;
  embed(texts: string[], inputType: "query" | "document"): Promise<number[][]>;
};

/** True when documents are embedded by the mock (demo retrieval), the default without a Voyage key. */
export function usesMockEmbedding(env: Record<string, string | undefined> = process.env): boolean {
  return (env.EMBEDDING_PROVIDER || (env.VOYAGE_API_KEY ? "voyage" : "mock")).toLowerCase() === "mock";
}

export function embedderFromEnv(env: Record<string, string | undefined> = process.env): Embedder {
  const key = env.VOYAGE_API_KEY ?? "";
  const provider = (env.EMBEDDING_PROVIDER || (key ? "voyage" : "mock")).toLowerCase();
  if (provider === "mock") {
    return { provider: "mock", model: MOCK_EMBEDDING_MODEL, embed: async (texts) => texts.map(mockEmbedding) };
  }
  if (provider === "voyage") {
    if (!key) throw new Error("EMBEDDING_PROVIDER=voyage needs VOYAGE_API_KEY");
    const model = env.VOYAGE_MODEL || DEFAULT_VOYAGE_MODEL;
    return {
      provider: "voyage",
      model,
      async embed(texts, inputType) {
        const out: number[][] = [];
        for (let i = 0; i < texts.length; i += BATCH) {
          out.push(...(await voyage(texts.slice(i, i + BATCH), inputType, model, key)));
        }
        return out;
      },
    };
  }
  throw new Error("EMBEDDING_PROVIDER must be mock or voyage");
}

async function voyage(texts: string[], inputType: string, model: string, key: string): Promise<number[][]> {
  const res = await fetch(VOYAGE_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ input: texts, model, input_type: inputType, output_dimension: EMBEDDING_DIMENSIONS }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Embedding request failed (${res.status})`);
  const data = (await res.json()) as { data?: { index: number; embedding: number[] }[] };
  const vectors = [...(data.data ?? [])].sort((a, b) => a.index - b.index).map((r) => r.embedding);
  if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
    throw new Error("Unexpected embedding response");
  }
  return vectors;
}
