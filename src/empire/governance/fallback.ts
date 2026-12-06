/**
 * Fallback tiers (spec §10.4), decided by code, never by the model.
 *
 * Tier 1, retry once: `withRetry` repeats an LLM call once after a short
 * jittered pause when the engine was unreachable and nothing had streamed yet
 * (an LLM call is idempotent; tools and approved side effects never retry).
 * It is the only retry layer; the breaker (`engines/breaker.ts`) sits under it.
 *
 * Tier 2, reduced plan: `withEngineFallback` hands a call to a smaller engine
 * when the primary one is down, its breaker is open, or its model is missing.
 * Used for Deep work: deep model → the normal worker. Each hand-over is
 * reported (ledger `fallback.engine`).
 *
 * Tier 3, honest partial result: when the worker itself is down the request
 * ends with the engine's honest error and the task stays resumable
 * (`fallbackOutcome` → ledger state `input_required`, the "Continue" banner);
 * when the governor stops a stuck run it ends with its honest partial line
 * (`governance/resources.ts`).
 *
 * Engine down → degraded behaviour (the rest of the §10.4 table):
 * - talker → the worker answers (`app/talker.ts` returns undefined on any failure)
 * - TTS → text only; STT → keyboard (voice services report their own errors)
 * - embedder → FTS-only search (memory retrieval today is FTS only)
 */
import { ProviderError, type ModelProvider } from '../../engines/llm/index.ts';
import { outcomeFor, type LedgerOutcome } from '../ledger/index.ts';

export interface RetryOptions {
  /** Base pause before the retry, in ms; a random jitter of up to the same again is added. */
  readonly baseDelayMs?: number;
  readonly random?: () => number;
  readonly sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const defaultSleep = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  if (signal.aborted) {
    reject(new ProviderError('cancelled'));
    return;
  }
  const timer = setTimeout(() => {
    signal.removeEventListener('abort', onAbort);
    resolve();
  }, ms);
  const onAbort = (): void => {
    clearTimeout(timer);
    reject(new ProviderError('cancelled'));
  };
  signal.addEventListener('abort', onAbort, { once: true });
});

function isDown(error: unknown): boolean {
  return error instanceof ProviderError && error.code === 'unavailable';
}

/** Tier 1: one retry of an unreachable LLM call that had not streamed anything. */
export function withRetry(provider: ModelProvider, options: RetryOptions = {}): ModelProvider {
  const base = options.baseDelayMs ?? 750;
  const random = options.random ?? Math.random;
  const sleep = options.sleep ?? defaultSleep;
  return {
    id: provider.id,
    complete: async (messages, signal, tools, onText, system) => {
      let streamed = false;
      const listen = onText ? (text: string): void => { streamed = true; onText(text); } : undefined;
      try {
        return await provider.complete(messages, signal, tools, listen, system);
      } catch (error) {
        if (!isDown(error) || streamed || signal.aborted) throw error;
        await sleep(base + Math.floor(random() * base), signal);
        return provider.complete(messages, signal, tools, listen, system);
      }
    },
    ...(provider.supportsTools ? { supportsTools: () => provider.supportsTools!() } : {}),
    ...(provider.supportsVision ? { supportsVision: () => provider.supportsVision!() } : {}),
    ...(provider.prime ? { prime: (system, tools, signal) => provider.prime!(system, tools, signal) } : {}),
  };
}

export interface EngineFallbackEvent {
  readonly from: string;
  readonly to: string;
  readonly reason: 'unavailable' | 'model-not-found';
}

/**
 * Tier 2: calls go to `primary`; when it is down (breaker open included) or its
 * model is missing, the same call goes to `fallback`, and so do the calls
 * after it for the rest of this provider's life (one request), so a run does
 * not bounce between models.
 */
export function withEngineFallback(
  primary: { readonly provider: ModelProvider; readonly model: string },
  fallback: { readonly provider: ModelProvider; readonly model: string },
  onFallback?: (event: EngineFallbackEvent) => void,
): ModelProvider {
  let current = primary;
  const canFallBack = (error: unknown): error is ProviderError =>
    error instanceof ProviderError && (error.code === 'unavailable' || error.code === 'model-not-found');
  return {
    id: primary.provider.id,
    complete: async (messages, signal, tools, onText, system) => {
      try {
        return await current.provider.complete(messages, signal, tools, onText, system);
      } catch (error) {
        if (current === fallback || signal.aborted || !canFallBack(error)) throw error;
        current = fallback;
        try {
          onFallback?.({ from: primary.model, to: fallback.model, reason: error.code === 'model-not-found' ? 'model-not-found' : 'unavailable' });
        } catch {
          // Reporting never breaks the request.
        }
        return fallback.provider.complete(messages, signal, tools, onText, system);
      }
    },
    ...(primary.provider.supportsTools ? { supportsTools: () => current.provider.supportsTools?.() ?? Promise.resolve(true) } : {}),
    ...(primary.provider.supportsVision ? { supportsVision: () => current.provider.supportsVision?.() ?? Promise.resolve(false) } : {}),
    // Priming warms the primary only; a fallback engine is cold by definition.
    ...(primary.provider.prime ? { prime: (system, tools, signal) => primary.provider.prime!(system, tools, signal) } : {}),
  };
}

/**
 * Tier 3 for an engine that is down: the task is paused (resumable, offered
 * for "continue") instead of failed. Everything else maps as `outcomeFor`.
 */
export function fallbackOutcome(error: unknown): LedgerOutcome {
  if (error instanceof ProviderError && error.code === 'unavailable' && error.engine === 'ollama') {
    return { kind: 'paused', reason: 'engine-down' };
  }
  return outcomeFor(error);
}
