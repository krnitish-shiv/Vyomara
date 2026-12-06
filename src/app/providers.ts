/**
 * The cloud helper's models (ADR-0035) in fallback order, each behind its own
 * breaker; empty when the cloud helper is off, so no cloud call can happen.
 */
export function createCloudEngines(config: AppConfig): readonly CloudEngine[] {
  const cloud = config.cloudHelper;
  if (!cloud) return [];
  return cloud.models.map(model => ({
    model,
    provider: withBreaker(new OpenAICompatibleProvider({
      id: cloud.service,
      baseUrl: cloud.baseUrl,
      model,
      apiKey: cloud.apiKey,
      maxResponseChars: 16_000,
    }), breakerFor(`cloud:${cloud.baseUrl}:${model}`), 'cloud'),
  }));
}

/** The worker engine (with its breaker) and the talker engine for a configuration. */
import type { AppConfig } from '../config/config.ts';
import { breakerFor, withBreaker } from '../engines/breaker.ts';
import { type ModelProvider, OllamaProvider, OpenAICompatibleProvider, PlaceholderProvider } from '../engines/llm/index.ts';
import type { CloudEngine } from '../empire/desks/index.ts';
import { TALKER_NUM_CTX } from '../engines/talker.ts';
import { withMode } from '../engines/modes.ts';
import { withEngineFallback, withRetry, type EngineFallbackEvent } from '../empire/governance/fallback.ts';

/**
 * The worker for a request in the config's mode, with the spec §10.4 tiers:
 * normal mode retries an unreachable call once (tier 1); Deep work falls back
 * to the normal worker when the deep model is down or missing (tier 2), with
 * its own breaker so a failing deep model does not block the fallback.
 * `config` is the config before `withMode`.
 */
export function createWorkerProvider(config: AppConfig, onFallback?: (event: EngineFallbackEvent) => void): ModelProvider {
  const moded = withMode(config);
  const normal = withMode({ ...config, mode: 'normal' });
  const worker = withRetry(createProvider(normal));
  if (moded === normal || moded.ollamaModel === normal.ollamaModel) return worker;
  return withEngineFallback(
    { provider: createProvider(moded, 'deep'), model: moded.ollamaModel },
    { provider: worker, model: normal.ollamaModel },
    onFallback,
  );
}

/** The worker engine behind its breaker; `lane` gives a model its own breaker (the deep model). */
export function createProvider(config: AppConfig, lane?: string): ModelProvider {
  return config.provider === 'ollama'
    ? withBreaker(new OllamaProvider({
      baseUrl: config.ollamaBaseUrl,
      model: config.ollamaModel,
      numCtx: config.ollamaNumCtx,
      think: config.ollamaThink,
      maxResponseChars: config.maxResponseChars,
      maxToolCallArgumentsChars: config.maxToolInputChars,
    }), breakerFor(`ollama:${config.ollamaBaseUrl}${lane ? `:${lane}` : ''}`))
    : new PlaceholderProvider();
}


/** The talker engine for `model`, with the pinned context the warm-up also uses. */
export function createTalkerProvider(config: AppConfig, model: string): OllamaProvider {
  return new OllamaProvider({
    baseUrl: config.ollamaBaseUrl,
    model,
    numCtx: TALKER_NUM_CTX,
    think: false,
    maxResponseChars: 2_000,
  });
}
