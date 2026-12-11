/**
 * The embedder (spec §9.1): Qwen3-Embedding-0.6B through Ollama's /api/embed,
 * loaded on demand (`keep_alive` 2 minutes) and cut to 512 dimensions
 * (Matryoshka: the first dimensions carry the most), then L2-normalised so a
 * dot product is the cosine. Failures are ProviderErrors so a breaker can
 * guard it; callers treat any failure as "no vector this time".
 */
import { ProviderError } from './llm/index.ts';

export const EMBED_DIMENSIONS = 512;
/** Most texts per request (the index job sends batches). */
export const MAX_EMBED_BATCH = 64;

export interface Embedder {
  readonly model: string;
  embed(texts: readonly string[], signal: AbortSignal): Promise<Float32Array[]>;
}

/** First `dimensions` values, scaled to unit length (zero vectors stay zero). */
export function normalize(values: ArrayLike<number>, dimensions = EMBED_DIMENSIONS): Float32Array {
  const out = new Float32Array(Math.min(dimensions, values.length));
  let sum = 0;
  for (let index = 0; index < out.length; index += 1) {
    out[index] = values[index] ?? 0;
    sum += out[index]! * out[index]!;
  }
  const length = Math.sqrt(sum);
  if (length > 0) for (let index = 0; index < out.length; index += 1) out[index]! /= length;
  return out;
}

/** Dot product of two unit vectors: their cosine similarity (shorter length wins). */
export function cosine(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index += 1) sum += a[index]! * b[index]!;
  return sum;
}

export class OllamaEmbedder implements Embedder {
  readonly model: string;
  readonly #baseUrl: string;
  readonly #fetch: typeof fetch;

  constructor(options: { readonly baseUrl: string; readonly model: string; readonly fetch?: typeof fetch }) {
    this.#baseUrl = options.baseUrl;
    this.model = options.model;
    this.#fetch = options.fetch ?? fetch;
  }

  async embed(texts: readonly string[], signal: AbortSignal): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    if (texts.length > MAX_EMBED_BATCH) throw new ProviderError('malformed-response');
    let response: Response;
    try {
      response = await this.#fetch(new URL('/api/embed', this.#baseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: this.model, input: texts, keep_alive: '2m', truncate: true }),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw new ProviderError('cancelled');
      throw new ProviderError('unavailable');
    }
    if (response.status === 404) throw new ProviderError('model-not-found');
    if (!response.ok) throw new ProviderError('unavailable');
    const body = await response.json().catch(() => undefined) as { embeddings?: unknown } | undefined;
    const rows = body?.embeddings;
    if (!Array.isArray(rows) || rows.length !== texts.length || !rows.every(row => Array.isArray(row) && row.length > 0 && row.every(value => typeof value === 'number'))) {
      throw new ProviderError('malformed-response');
    }
    return (rows as number[][]).map(row => normalize(row));
  }
}
