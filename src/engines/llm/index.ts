/** Public API of the language-model engines. Other modules import only this file. */
export * from './provider.ts';
export { OllamaProvider, type OllamaProviderOptions } from './ollama/client.ts';
export { MAX_MODEL_TOOLS, ollamaThinkValue, stripThinking } from './ollama/wire.ts';
export {
  cloudBaseUrl,
  OpenAICompatibleProvider,
  type CloudLimits,
  type OpenAICompatibleOptions,
} from './openai-compat.ts';
export { PlaceholderProvider } from './placeholder.ts';
