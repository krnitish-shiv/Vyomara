/**
 * Decorators that put model calls and memory reads into a request's trace
 * without the agent knowing about tracing (layer 3 never imports the empire).
 */
import { createHash } from 'node:crypto';
import type { ModelProvider, ProviderUsage } from '../../engines/llm/index.ts';
import type { MemoryEntry, MemoryPort } from '../../storage/memory-store.ts';
import { errorCode, type RequestTrace } from './tracer.ts';

/**
 * A short hash of the prompt prefix Ollama caches (system prompt + tool names
 * in order). Two calls with the same hash can share the prefix cache; a change
 * between calls of one conversation is a cache miss (~45 s per 8k tokens).
 */
export function prefixHash(system: string | undefined, toolNames: readonly string[]): string {
  return createHash('sha256').update(system ?? '').update('\u0000').update(toolNames.join(',')).digest('hex').slice(0, 12);
}

function replyShape(result: unknown): Record<string, unknown> {
  if (typeof result !== 'object' || result === null) return {};
  const record = result as { kind?: unknown; calls?: unknown; usage?: ProviderUsage };
  const usage = record.usage;
  return {
    ...(typeof record.kind === 'string' ? { result: record.kind } : {}),
    ...(Array.isArray(record.calls) ? { calls: record.calls.length } : {}),
    ...(usage ? {
      promptTokens: usage.promptTokens,
      outputTokens: usage.outputTokens,
      ...(usage.prefillMs === undefined ? {} : { prefillMs: usage.prefillMs }),
      ...(usage.decodeMs === undefined ? {} : { decodeMs: usage.decodeMs }),
    } : {}),
  };
}

/** Every `complete` call becomes a `model` span: role, model, prefix hash, first-token and total time. */
export function traceProvider(
  provider: ModelProvider,
  trace: RequestTrace,
  info: { readonly role: string; readonly model: string },
): ModelProvider {
  return {
    id: provider.id,
    complete: async (messages, signal, tools, onText, system) => {
      const span = trace.begin('model', `${info.role} · ${info.model}`, {
        role: info.role,
        model: info.model,
        messages: messages.length,
        tools: tools?.length ?? 0,
        prefix: prefixHash(system, (tools ?? []).map(tool => tool.id)),
      });
      let firstTokenMs: number | undefined;
      const timedOnText = onText
        ? (text: string): void => {
          if (firstTokenMs === undefined) firstTokenMs = span.elapsed();
          onText(text);
        }
        : undefined;
      try {
        const result = await provider.complete(messages, signal, tools, timedOnText, system);
        span.end('ok', { ...replyShape(result), ...(firstTokenMs === undefined ? {} : { firstTokenMs }) });
        return result;
      } catch (error) {
        const code = errorCode(error);
        span.end(code === 'cancelled' ? 'canceled' : 'error', { code, ...(firstTokenMs === undefined ? {} : { firstTokenMs }) });
        throw error;
      }
    },
    ...(provider.supportsTools ? { supportsTools: () => provider.supportsTools!() } : {}),
    ...(provider.supportsVision ? { supportsVision: () => provider.supportsVision!() } : {}),
    ...(provider.prime ? { prime: (system, tools, signal) => provider.prime!(system, tools, signal) } : {}),
  };
}

/**
 * Memory reads and writes become `memory` spans with counts only: never the
 * text of an item (a private-vault item must not reach the trace file).
 */
export function traceMemory(memory: MemoryPort, trace: RequestTrace): MemoryPort {
  return {
    relevant: (project, maxChars, query): MemoryEntry[] => {
      const span = trace.begin('memory', 'memory.retrieve');
      try {
        const items = memory.relevant(project, maxChars, query);
        span.end('ok', { items: items.length, chars: items.reduce((sum, item) => sum + item.text.length, 0) });
        return items;
      } catch (error) {
        span.end('error', { code: errorCode(error) });
        throw error;
      }
    },
    add: (text, project) => {
      const span = trace.begin('memory', 'memory.add');
      try {
        const result = memory.add(text, project);
        span.end('ok', { duplicate: result.duplicate });
        return result;
      } catch (error) {
        span.end('error', { refused: true });
        throw error;
      }
    },
    list: () => memory.list(),
    remove: id => {
      const removed = memory.remove(id);
      trace.event('memory', 'memory.remove', { removed });
      return removed;
    },
  };
}
