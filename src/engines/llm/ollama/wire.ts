/** Ollama wire format: think settings, keep-alive, and message/tool conversion. */
import type { SessionMessage } from '../../../session/session.ts';
import type { ModelToolDefinition } from '../../../core/contracts/tool.ts';
import { ProviderError, type ProviderUsage } from '../provider.ts';

/**
 * The `think` value Ollama expects for this model. gpt-oss ignores true/false
 * and takes a reasoning level instead: "low" for off (it cannot fully stop
 * reasoning), "medium" for on.
 */
export function ollamaThinkValue(model: string, think: boolean | undefined): boolean | 'low' | 'medium' | undefined {
  if (think === undefined) return undefined;
  if (/(?:^|[/:])gpt-oss\b/iu.test(model)) return think ? 'medium' : 'low';
  return think;
}

/**
 * How long Ollama keeps the model (and its cached prompt) loaded after a
 * request. Reloading and re-reading the ~10k-token prompt takes about a
 * minute on a 14B model, which a voice assistant cannot afford after a short
 * break; the app frees the model itself when it quits.
 */
export const OLLAMA_KEEP_ALIVE = '4h';

export const THINK_BLOCK = /<think>[\s\S]*?(?:<\/think>|$)/gu;

/** Remove reasoning blocks that some models emit inline. */
export function stripThinking(text: string): string {
  return text.replace(THINK_BLOCK, '').replace(/^\s+/u, '');
}

export const TOOL_NAME = /^[a-z][a-z0-9_.-]{0,63}$/;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isToolArguments(value: unknown): value is Readonly<Record<string, unknown>> {
  return isRecord(value);
}

export function isValidToolCallIndex(value: unknown): boolean {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value < 10;
}

export function ollamaMessage(message: SessionMessage): Record<string, unknown> {
  if (message.role === 'assistant' && message.kind === 'tool-call') {
    return {
      role: 'assistant',
      content: message.content,
      tool_calls: message.toolCalls.map(call => ({
        function: { name: call.toolId, arguments: call.arguments },
      })),
    };
  }
  if (message.role === 'tool') {
    return { role: 'tool', tool_name: message.toolId, content: message.content };
  }
  if (message.role === 'user') {
    // The app's context for the turn goes ahead of the user's words (see buildTurnContext).
    const content = message.context === undefined ? message.content : `${message.context}\n\n${message.content}`;
    return { role: 'user', content, ...(message.images && message.images.length > 0 ? { images: message.images } : {}) };
  }
  return { role: message.role, content: message.content };
}

/** Built-in tools plus room for MCP servers; each tool costs prompt tokens, so this stays bounded. */
export const MAX_MODEL_TOOLS = 64;

export function ollamaTools(tools: readonly ModelToolDefinition[]): readonly Record<string, unknown>[] {
  if (tools.length > MAX_MODEL_TOOLS) throw new ProviderError('malformed-response');
  const seen = new Set<string>();
  return tools.map(tool => {
    if (
      !TOOL_NAME.test(tool.id) ||
      seen.has(tool.id) ||
      tool.description.trim() === '' ||
      tool.description.length > 2048 ||
      tool.parameters.type !== 'object' ||
      tool.parameters.additionalProperties !== false
    ) {
      throw new ProviderError('malformed-response');
    }
    seen.add(tool.id);
    const required = new Set(tool.parameters.required ?? []);
    const properties = Object.fromEntries(
      Object.entries(tool.parameters.properties).map(([name, property]) => {
        const { nullable, ...schema } = property;
        return [
          name,
          nullable === true && !required.has(name)
            ? { ...schema, type: [property.type, 'null'] }
            : schema,
        ];
      }),
    );
    return {
      type: 'function',
      function: {
        name: tool.id,
        description: tool.description,
        parameters: {
          ...tool.parameters,
          properties,
        },
      },
    };
  });
}

export function omitNullableOptionalArguments(
  toolId: string,
  args: Readonly<Record<string, unknown>>,
  tools: readonly ModelToolDefinition[],
): Readonly<Record<string, unknown>> {
  const tool = tools.find(candidate => candidate.id === toolId);
  if (!tool) return args;
  const required = new Set(tool.parameters.required ?? []);
  const normalized = { ...args };
  for (const [name, property] of Object.entries(tool.parameters.properties)) {
    if (property.nullable === true && !required.has(name) && normalized[name] === null) {
      delete normalized[name];
    }
  }
  return normalized;
}

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1e9 ? value : undefined;

/** Ollama's done-line counters (`prompt_eval_count`, `eval_count`, durations in ns) as usage; undefined when absent. */
export function ollamaUsage(payload: Record<string, unknown>): ProviderUsage | undefined {
  const promptTokens = count(payload.prompt_eval_count);
  const outputTokens = count(payload.eval_count);
  if (promptTokens === undefined && outputTokens === undefined) return undefined;
  const ms = (value: unknown): number | undefined => {
    const ns = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
    return ns === undefined ? undefined : Math.round(ns / 1e6);
  };
  const prefillMs = ms(payload.prompt_eval_duration);
  const decodeMs = ms(payload.eval_duration);
  return {
    promptTokens: promptTokens ?? 0,
    outputTokens: outputTokens ?? 0,
    ...(prefillMs === undefined ? {} : { prefillMs }),
    ...(decodeMs === undefined ? {} : { decodeMs }),
  };
}
