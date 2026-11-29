/** The worker engine (with its breaker) and the talker engine for a configuration. */
import type { AppConfig } from '../config/config.ts';
import { breakerFor, withBreaker } from '../engines/breaker.ts';
import { type ModelProvider, OllamaProvider, PlaceholderProvider } from '../engines/llm/index.ts';
import { TALKER_NUM_CTX } from '../engines/talker.ts';

export function createProvider(config: AppConfig): ModelProvider {
  return config.provider === 'ollama'
    ? withBreaker(new OllamaProvider({
      baseUrl: config.ollamaBaseUrl,
      model: config.ollamaModel,
      numCtx: config.ollamaNumCtx,
      think: config.ollamaThink,
      maxResponseChars: config.maxResponseChars,
      maxToolCallArgumentsChars: config.maxToolInputChars,
    }), breakerFor(`ollama:${config.ollamaBaseUrl}`))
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
