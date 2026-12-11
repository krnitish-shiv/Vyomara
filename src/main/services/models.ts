/** Small helpers about the worker model: the status the renderer shows and an Ollama client for it. */
import type { AppConfig } from '../../config/config.ts';
import { OllamaProvider } from '../../engines/llm/index.ts';

export function providerStatus(current: AppConfig) {
  return {
    provider: current.provider,
    model: current.ollamaModel,
    contextTokens: current.ollamaNumCtx,
    // The task budget (spec §7.3), shown in the Bahi-khata drawer.
    budget: { toolCalls: current.maxToolCalls, wallSeconds: current.taskWallSeconds },
  };
}

export function ollamaProvider(current: AppConfig): OllamaProvider {
  return new OllamaProvider({ baseUrl: current.ollamaBaseUrl, model: current.ollamaModel });
}
