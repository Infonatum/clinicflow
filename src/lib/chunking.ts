/**
 * Splits a policy document into retrieval chunks of a few hundred tokens with a small overlap.
 *
 * Why chunk: retrieval returns passages, not documents. A chunk must be small enough to be about one thing (so its
 * embedding is specific and the model reads only what matters) and big enough to carry the whole rule (amount,
 * condition and deadline together). Why overlap: a rule split across two chunks still appears whole in one of them.
 *
 * Units, from coarse to fine: paragraphs, then sentences (only for a paragraph longer than a chunk), then word
 * windows (only for a sentence longer than a chunk). Units are packed in order up to the target size; each new chunk
 * starts with the last units of the previous one that fit in the overlap. Tokens are estimated at 4 characters each,
 * close enough for English and Portuguese prose and free of any tokenizer dependency.
 */

export const CHARS_PER_TOKEN = 4;
export const CHUNK_TOKENS = 300;
export const OVERLAP_TOKENS = 50;

export type ChunkOptions = { chunkTokens?: number; overlapTokens?: number };

function words(text: string, max: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (current && current.length + 1 + w.length > max) {
      out.push(current);
      current = "";
    }
    // A single "word" longer than a chunk (a pasted URL, say) is cut at the limit.
    for (let rest = w; rest; rest = rest.slice(max)) {
      const part = rest.slice(0, max);
      current = current ? `${current} ${part}` : part;
      if (rest.length > max) {
        out.push(current);
        current = "";
      }
    }
  }
  if (current) out.push(current);
  return out;
}

function units(body: string, max: number): string[] {
  const out: string[] = [];
  for (const paragraph of body.split(/\n\s*\n/)) {
    const p = paragraph.replace(/[ \t]+/g, " ").trim();
    if (!p) continue;
    if (p.length <= max) {
      out.push(p);
      continue;
    }
    for (const sentence of p.split(/(?<=[.!?])\s+/)) {
      if (sentence.length <= max) out.push(sentence);
      else out.push(...words(sentence, max));
    }
  }
  return out;
}

export function chunkText(body: string, opts: ChunkOptions = {}): string[] {
  const max = (opts.chunkTokens ?? CHUNK_TOKENS) * CHARS_PER_TOKEN;
  const overlap = (opts.overlapTokens ?? OVERLAP_TOKENS) * CHARS_PER_TOKEN;
  const size = (parts: string[]) => parts.reduce((n, p) => n + p.length + 2, -2);

  const chunks: string[] = [];
  let current: string[] = [];
  let fresh = 0; // units in `current` that are not overlap from the previous chunk
  for (const unit of units(body, max)) {
    if (fresh > 0 && size([...current, unit]) > max) {
      chunks.push(current.join("\n\n"));
      // Carry the last units that fit in the overlap, as long as the next unit still fits after them.
      const carry: string[] = [];
      for (let i = current.length - 1; i >= 0; i--) {
        const candidate = [current[i] ?? "", ...carry];
        if (size(candidate) > overlap || size([...candidate, unit]) > max) break;
        carry.unshift(current[i] ?? "");
      }
      current = carry;
      fresh = 0;
    }
    current.push(unit);
    fresh++;
  }
  if (fresh > 0) chunks.push(current.join("\n\n"));
  return chunks;
}

/**
 * The text that gets embedded for a chunk: the document title, then the chunk. A chunk like "It is $25 after 30 days"
 * says nothing about what "it" is; the title ("Late payment policy") puts it back. Only the chunk is stored and shown.
 */
export function embeddingText(title: string, content: string): string {
  return `${title}\n\n${content}`;
}
