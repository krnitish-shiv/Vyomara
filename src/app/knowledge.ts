/**
 * The knowledge index in the app (spec §4.3, §9.1): the request's embedding
 * for retrieval, and the background job that embeds memory items. Both are
 * off unless `config.embeddings`; both treat any embedder failure (model not
 * pulled, Ollama busy, too slow) as "FTS only this time" and never fail a
 * request. A breaker stops asking a dead embedder on every turn.
 */
import type { AppConfig } from '../config/config.ts';
import { CircuitBreaker, breakerFor } from '../engines/breaker.ts';
import { cosine, MAX_EMBED_BATCH, OllamaEmbedder, type Embedder } from '../engines/embed.ts';
import { MemoryItemStore, type TwinId } from '../storage/memory-items.ts';

/** How long a request waits for its embedding before going FTS-only (a cold load takes longer; the next turn is warm). */
export const QUERY_EMBED_TIMEOUT_MS = 800;

function embedderFor(config: AppConfig): Embedder {
  return new OllamaEmbedder({ baseUrl: config.ollamaBaseUrl, model: config.embedModel });
}

function breaker(config: AppConfig): CircuitBreaker {
  return breakerFor(`ollama-embed:${config.ollamaBaseUrl}`, { failureThreshold: 2, coolDownMs: 60_000 });
}

/** The request's unit vector, or undefined (index off, embedder down or slow, empty text). */
export async function queryVector(
  config: AppConfig,
  text: string,
  signal: AbortSignal,
  embedder: Embedder = embedderFor(config),
): Promise<{ readonly vector: Float32Array; readonly model: string } | undefined> {
  if (!config.embeddings || text.trim() === '') return undefined;
  const guard = breaker(config);
  if (!guard.allow()) return undefined;
  // A held timer (not AbortSignal.timeout, which does not keep the process alive) bounds the wait.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), QUERY_EMBED_TIMEOUT_MS);
  try {
    const [vector] = await embedder.embed([text.slice(0, 2_000)], AbortSignal.any([signal, timeout.signal]));
    guard.success();
    return vector ? { vector, model: embedder.model } : undefined;
  } catch {
    // A timeout is not the embedder's fault (it may be loading); only real failures count.
    if (!signal.aborted && !timeout.signal.aborted) guard.failure();
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Embeds up to one batch of items with no vector yet; returns how many were indexed. */
export async function indexMemories(config: AppConfig, signal: AbortSignal, embedder: Embedder = embedderFor(config)): Promise<number> {
  if (!config.embeddings) return 0;
  const store = new MemoryItemStore(config.dataDirectory);
  try {
    const items = store.unembedded(embedder.model, MAX_EMBED_BATCH);
    if (items.length === 0) return 0;
    const vectors = await embedder.embed(items.map(item => item.text), signal);
    items.forEach((item, index) => {
      const vector = vectors[index];
      if (vector) store.setVector(item.id, embedder.model, vector);
    });
    return items.length;
  } finally {
    store.close();
  }
}

/** Cosine at which a reply sentence counts as saying a forbidden item (spec §4.2 "embedding similarity"). */
export const SEMANTIC_LEAK_THRESHOLD = 0.86;

/**
 * The backstop after the string check: ids of items kept from `twin` that a
 * sentence of `reply` says in other words. Needs the index on and the items
 * embedded; any embedder trouble means "no semantic hits" (the string check
 * already ran). Up to 8 sentences, one embedder call.
 */
export async function semanticLeaks(
  config: AppConfig,
  store: Pick<MemoryItemStore, 'forbiddenFor' | 'vectorsFor'>,
  twin: TwinId,
  reply: string,
  signal: AbortSignal,
  embedder: Embedder = embedderFor(config),
): Promise<readonly string[]> {
  if (!config.embeddings || reply.trim() === '') return [];
  const forbidden = store.forbiddenFor(twin);
  if (forbidden.length === 0) return [];
  const vectors = store.vectorsFor(forbidden.map(item => item.id), embedder.model);
  if (vectors.size === 0) return [];
  const sentences = reply.split(/(?<=[.!?।])\s+|\n+/u).map(part => part.trim()).filter(part => part.split(/\s+/u).length >= 3).slice(0, 8);
  if (sentences.length === 0) return [];
  const guard = breaker(config);
  if (!guard.allow()) return [];
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), QUERY_EMBED_TIMEOUT_MS * 2);
  try {
    const embedded = await embedder.embed(sentences, AbortSignal.any([signal, timeout.signal]));
    guard.success();
    return [...vectors.entries()]
      .filter(([, secret]) => embedded.some(sentence => cosine(sentence, secret) >= SEMANTIC_LEAK_THRESHOLD))
      .map(([id]) => id);
  } catch {
    if (!signal.aborted && !timeout.signal.aborted) guard.failure();
    return [];
  } finally {
    clearTimeout(timer);
  }
}
