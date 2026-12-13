/**
 * Deterministic "hashed bag of words" embedding: the demo's embedding when no VOYAGE_API_KEY is set.
 *
 * Each word and each pair of neighbouring words is hashed (32-bit FNV-1a) to one of EMBEDDING_DIMENSIONS positions,
 * with a +1 or -1 sign, and the vector is L2-normalized. Texts that share words point in similar directions, so cosine
 * distance ranks them close; it matches words, not meaning. No network, no key, same output on every machine.
 *
 * This is a copy of assistant/embeddings.py (the assistant embeds questions there, the app embeds documents here).
 * Both must produce the same vectors: tests/fixtures/mock-embeddings.json pins them on both sides.
 */

export const EMBEDDING_DIMENSIONS = 1024;
export const MOCK_EMBEDDING_MODEL = "mock-hash-v1";

// Function words without meaning for retrieval, English and Portuguese (without accents). Keep in sync with Python.
export const STOPWORDS: ReadonlySet<string> = new Set(
  `a an and are as at be by can could do does for from had has have how i if in is it its may me my no not of on
  or our per please should so than that the their them then there these they this to us was we were what when
  where which who why will with would you your
  ao aos as com como da das de do dos e ela ele em entre essa esse esta este eu foi ha isso mais mas me meu minha
  na nas no nos nossa nosso o os ou para pela pelo por pode qual quais quando que se sem ser seu sua sao tem um uma
  voce voces`
    .split(/\s+/)
    .filter(Boolean),
);

/** Lowercase, accents removed: "Política" -> "politica". */
export function normalize(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
}

function stem(token: string): string {
  // Light plural strip for both languages: "fees" -> "fee", "multas" -> "multa".
  return token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token;
}

export function tokens(text: string): string[] {
  return (normalize(text).match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOPWORDS.has(t)).map(stem);
}

/** Weighted features: every word (1.0) and every pair of neighbouring words (0.5). */
export function features(text: string): [string, number][] {
  const words = tokens(text);
  const out: [string, number][] = words.map((w) => [w, 1]);
  for (let i = 0; i + 1 < words.length; i++) out.push([`${words[i]} ${words[i + 1]}`, 0.5]);
  return out;
}

/** 32-bit FNV-1a over the UTF-8 bytes. */
export function fnv1a(value: string): number {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(value)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function mockEmbedding(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const [feature, weight] of features(text)) {
    const h = fnv1a(feature);
    const i = h % EMBEDDING_DIMENSIONS;
    vec[i] = (vec[i] ?? 0) + ((h >>> 16) & 1 ? -weight : weight);
  }
  let sum = 0;
  for (const v of vec) sum += v * v;
  const norm = Math.sqrt(sum);
  if (norm === 0) {
    // No searchable words: a fixed unit vector (a zero vector has no direction and the column rejects it).
    vec[0] = 1;
    return vec;
  }
  return vec.map((v) => v / norm);
}
