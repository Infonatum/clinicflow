/**
 * Builds the chunk rows of a policy document: split (src/lib/chunking.ts), embed (src/server/embeddings.ts) and tag
 * each vector with the model that produced it. Used when a document is saved (data.ts) and by the seed.
 * Not marked server-only because the seed script (tsx) imports it.
 */
import type { clinicDocumentChunks } from "@/db/schema";
import { chunkText, embeddingText } from "@/lib/chunking";
import { type Embedder, embedderFromEnv } from "./embeddings";

export type ChunkRow = typeof clinicDocumentChunks.$inferInsert;

export async function buildChunkRows(
  doc: { id: string; clinicId: string; title: string; body: string },
  embedder: Embedder = embedderFromEnv(),
): Promise<ChunkRow[]> {
  const chunks = chunkText(doc.body);
  const vectors = await embedder.embed(
    chunks.map((c) => embeddingText(doc.title, c)),
    "document",
  );
  return chunks.map((content, chunkIndex) => ({
    documentId: doc.id,
    clinicId: doc.clinicId,
    chunkIndex,
    content,
    embedding: vectors[chunkIndex] ?? [],
    embeddingModel: embedder.model,
  }));
}
