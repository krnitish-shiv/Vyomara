/** Checking model responses and tool support, and safe error codes. */
import type { AppConfig } from '../../config/config.ts';
import { OperationStoppedError, runBounded } from '../../core/text/bounded.ts';
import { type ModelProvider, ProviderError, type ProviderResponse } from '../../engines/llm/index.ts';
import { TOOL_ID_PATTERN } from '../../tools/contracts.ts';
import { ToolExecutionError } from '../../tools/executor.ts';
import { isRecord } from '../describe-tool-call.ts';
import { AgentError } from './types.ts';

export function safeErrorCode(error: unknown, fallback = 'internal-error'): string {
  if (error instanceof AgentError || error instanceof ToolExecutionError || error instanceof ProviderError) {
    return error.code;
  }
  if (error instanceof OperationStoppedError) return error.reason;
  return fallback;
}

export function parseProviderResponse(value: unknown, maxTextChars: number): ProviderResponse {
  if (!isRecord(value)) {
    throw new AgentError('The model returned an invalid response.', 'invalid-provider-response');
  }
  if (value.kind === 'final' && typeof value.text === 'string') {
    return { kind: 'final', text: value.text.slice(0, maxTextChars) };
  }
  if (value.kind === 'tool-calls' && Array.isArray(value.calls) && value.calls.length > 0) {
    const calls = value.calls.slice(0, 10).map(call => {
      if (
        !isRecord(call) ||
        typeof call.toolId !== 'string' ||
        !TOOL_ID_PATTERN.test(call.toolId) ||
        !isRecord(call.arguments)
      ) {
        throw new AgentError('The model returned an invalid tool call.', 'invalid-provider-response');
      }
      return { toolId: call.toolId, arguments: structuredClone(call.arguments) };
    });
    return {
      kind: 'tool-calls',
      content: typeof value.content === 'string' ? value.content.slice(0, maxTextChars) : '',
      calls,
    };
  }
  throw new AgentError('The model returned an invalid response.', 'invalid-provider-response');
}

/** Ask the provider whether the model can use tools, bounded so a stuck service cannot hang the request. */
export async function checkToolSupport(provider: ModelProvider, config: AppConfig, signal: AbortSignal): Promise<boolean> {
  if (!provider.supportsTools) return true;
  try {
    return await runBounded(() => provider.supportsTools?.() ?? Promise.resolve(true), Math.min(10_000, config.requestTimeoutMs), signal);
  } catch (error) {
    if (error instanceof OperationStoppedError && error.reason === 'cancelled') {
      throw new AgentError('Operation cancelled.', 'cancelled');
    }
    return true;
  }
}
