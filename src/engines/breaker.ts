/**
 * Circuit breakers per engine (spec §10.4). After a few consecutive
 * "engine is down" failures the breaker opens: calls fail at once with the
 * same honest error instead of waiting on a dead server, until a cool-down
 * passes and one trial call is let through (half-open).
 *
 * Only `unavailable` counts as a failure: a cancelled request, a bad model
 * name or a malformed reply says nothing about whether the engine is up.
 */
import { ProviderError, type ModelProvider, type ProviderEngine } from './llm/index.ts';

export type BreakerState = 'closed' | 'open' | 'half-open';

export interface BreakerOptions {
  /** Consecutive failures that open the breaker. */
  readonly failureThreshold?: number;
  /** How long it stays open before one trial call, in ms. */
  readonly coolDownMs?: number;
  readonly now?: () => number;
}

export class CircuitBreaker {
  readonly #threshold: number;
  readonly #coolDownMs: number;
  readonly #now: () => number;
  #failures = 0;
  #openedAt: number | undefined;

  constructor(options: BreakerOptions = {}) {
    this.#threshold = options.failureThreshold ?? 2;
    this.#coolDownMs = options.coolDownMs ?? 15_000;
    this.#now = options.now ?? Date.now;
  }

  get state(): BreakerState {
    if (this.#openedAt === undefined) return 'closed';
    return this.#now() - this.#openedAt >= this.#coolDownMs ? 'half-open' : 'open';
  }

  /** True when a call may go through (closed, or the half-open trial). */
  allow(): boolean {
    return this.state !== 'open';
  }

  success(): void {
    this.#failures = 0;
    this.#openedAt = undefined;
  }

  failure(): void {
    this.#failures += 1;
    if (this.state === 'half-open' || this.#failures >= this.#threshold) this.#openedAt = this.#now();
  }
}

/** One breaker per engine for the life of the process (providers are created per request). */
const breakers = new Map<string, CircuitBreaker>();

export function breakerFor(engine: string, options?: BreakerOptions): CircuitBreaker {
  let breaker = breakers.get(engine);
  if (!breaker) {
    breaker = new CircuitBreaker(options);
    breakers.set(engine, breaker);
  }
  return breaker;
}

/** Every breaker made so far and its state, for the Saltanat page (spec §10.4 "breaker status per engine"). */
export function breakerStates(): readonly { readonly engine: string; readonly state: BreakerState }[] {
  return [...breakers.entries()].map(([engine, breaker]) => ({ engine, state: breaker.state }));
}

function isDown(error: unknown): boolean {
  return error instanceof ProviderError && error.code === 'unavailable';
}

/**
 * Wraps a provider so its calls go through `breaker`. Optional methods are kept as they are.
 * `engine` only picks the open-breaker message (a cloud model must not say "Ollama").
 */
export function withBreaker(provider: ModelProvider, breaker: CircuitBreaker, engine: ProviderEngine = 'ollama'): ModelProvider {
  const guard = async <T>(call: () => Promise<T>): Promise<T> => {
    if (!breaker.allow()) throw new ProviderError('unavailable', engine);
    try {
      const result = await call();
      breaker.success();
      return result;
    } catch (error) {
      if (isDown(error)) breaker.failure();
      throw error;
    }
  };
  const wrapped: ModelProvider = {
    id: provider.id,
    complete: (messages, signal, tools, onText, system) =>
      guard(() => provider.complete(messages, signal, tools, onText, system)),
    ...(provider.supportsTools ? { supportsTools: () => provider.supportsTools!() } : {}),
    ...(provider.supportsVision ? { supportsVision: () => provider.supportsVision!() } : {}),
    ...(provider.prime ? { prime: (system, tools, signal) => guard(() => provider.prime!(system, tools, signal)) } : {}),
  };
  return wrapped;
}
