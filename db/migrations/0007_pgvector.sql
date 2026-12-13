-- Custom migration: drizzle-kit does not generate CREATE EXTENSION. pgvector adds the vector type, the <=> cosine
-- distance operator and HNSW indexes used by clinic_document_chunks (0008). Neon ships pgvector 0.8.7.
CREATE EXTENSION IF NOT EXISTS vector;
