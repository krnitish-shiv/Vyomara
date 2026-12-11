/** A deterministic provider used when no model is configured, and in tests. */
import type { SessionMessage } from '../../session/session.ts';
import type { ModelToolDefinition } from '../../core/contracts/tool.ts';
import { ProviderError, type ModelProvider, type ProviderResponse } from './provider.ts';
export class PlaceholderProvider implements ModelProvider {
  readonly id = 'deterministic-placeholder';

  async complete(
    _messages: readonly SessionMessage[],
    signal: AbortSignal,
    _tools?: readonly ModelToolDefinition[],
    onText?: (text: string) => void,
  ): Promise<ProviderResponse> {
    if (signal.aborted) throw new Error('Request cancelled.');
    const text = '[Placeholder provider] No language model is configured; this is a deterministic skeleton response.';
    if (onText) {
      for (let index = 0; index < text.length; index += 10) {
        if (signal.aborted) throw new ProviderError('cancelled');
        onText(text.slice(index, index + 10));
        await new Promise(resolve => setTimeout(resolve, 60));
      }
    }
    return {
      kind: 'final',
      text,
    };
  }
}
