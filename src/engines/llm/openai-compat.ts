/**
 * An OpenAI-compatible chat engine (POST {base}/chat/completions), used by the
 * opt-in cloud helper (ADR-0035). Off by default; the app builds one only when
 * the owner turns the cloud helper on.
 *
 * Safety rules for this file:
 * - The API key goes only into the Authorization header. It is never part of
 *   an error, a log line, or anything this class returns; errors carry fixed
 *   messages chosen by code, never the server's body.
 * - Every body is bounded (request bytes, response bytes, reply characters).
 * - Errors map to `ProviderError` codes so the circuit breaker can act:
 *   offline, 5xx and "upstream_capacity" are `unavailable` (the breaker trips);
 *   429 is `quota` (the daily free budget or rate limit; the breaker does not
 *   count it, the caller falls back instead).
 *
 * Streaming is not used: the cloud helper wants a whole report, and the reply
 * is handed to `onText` once at the end when a caller asks for text.
 */
import type { SessionMessage } from '../../session/session.ts';
import {
  ProviderError,
  type FetchImplementation,
  type ProviderErrorCode,
  type ModelProvider,
  type ProviderResponse,
} from './provider.ts';
import { readBoundedBody } from './ollama/stream.ts';
import { isRecord, isToolArguments, ollamaTools, stripThinking, TOOL_NAME } from './ollama/wire.ts';

/** The tool list type of the port, without importing the tools layer. */
type ModelTools = NonNullable<Parameters<ModelProvider['complete']>[2]>;

export interface OpenAICompatibleOptions {
  /** `https://…/v1`; plain http only on loopback (tests and local servers). */
  readonly baseUrl: string;
  readonly model: string;
  /** Read on each call; never stored in a readable field or printed. */
  readonly apiKey: () => string;
  /** Shown as `id` (e.g. "coarena"). */
  readonly id?: string;
  readonly fetchImplementation?: FetchImplementation;
  readonly maxRequestBytes?: number;
  readonly maxResponseBytes?: number;
  readonly maxResponseChars?: number;
  /** Per call, on top of the caller's signal. */
  readonly timeoutMs?: number;
}

/** What GET /limits reports, reduced to plain numbers (Coarena shape; other servers may lack it). */
export interface CloudLimits {
  readonly free?: boolean;
  readonly usdPerDay?: number;
  readonly leftUsdToday?: number;
  readonly requestsPerMinute?: number;
  readonly concurrency?: number;
}

/** Cloud failures say "cloud model", never "Ollama". */
function cloudError(code: ProviderErrorCode): ProviderError {
  return new ProviderError(code, 'cloud');
}

/** Errors from shared helpers (bounded reads, tool wire) carry the Ollama label; relabel them. */
function asCloudError(error: ProviderError): ProviderError {
  return error.engine === 'cloud' ? error : cloudError(error.code);
}

const fallbackSystemPrompt = 'You are a careful expert helper. Answer the task you are given.';

/** Checks a base URL: https anywhere, http only on loopback; no credentials, query or fragment. */
export function cloudBaseUrl(raw: string): string {
  const url = new URL(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const loopback = ['localhost', '127.0.0.1', '::1'].includes(host);
  if (
    !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) ||
    url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== ''
  ) {
    throw new Error('The cloud base URL must be https (or http on loopback), without credentials or query parameters.');
  }
  return `${url.origin}${url.pathname.replace(/\/+$/u, '')}`;
}

export class OpenAICompatibleProvider implements ModelProvider {
  readonly id: string;
  readonly model: string;
  readonly #baseUrl: string;
  readonly #apiKey: () => string;
  readonly #fetch: FetchImplementation;
  readonly #maxRequestBytes: number;
  readonly #maxResponseBytes: number;
  readonly #maxResponseChars: number;
  readonly #timeoutMs: number;

  constructor(options: OpenAICompatibleOptions) {
    this.#baseUrl = cloudBaseUrl(options.baseUrl);
    this.model = options.model;
    this.id = options.id ?? 'openai-compatible';
    this.#apiKey = options.apiKey;
    this.#fetch = options.fetchImplementation ?? fetch;
    this.#maxRequestBytes = options.maxRequestBytes ?? 256_000;
    this.#maxResponseBytes = options.maxResponseBytes ?? 2_000_000;
    this.#maxResponseChars = options.maxResponseChars ?? 32_000;
    this.#timeoutMs = options.timeoutMs ?? 120_000;
  }

  /** Vision is never used: pictures are private by default and are not sent to the cloud. */
  async supportsVision(): Promise<boolean> {
    return false;
  }

  async complete(
    messages: readonly SessionMessage[],
    signal: AbortSignal,
    tools: ModelTools = [],
    onText?: (text: string) => void,
    system?: string,
  ): Promise<ProviderResponse> {
    if (signal.aborted) throw cloudError('cancelled');
    let body: string;
    try {
      body = JSON.stringify({
        model: this.model,
        stream: false,
        messages: [{ role: 'system', content: system ?? fallbackSystemPrompt }, ...openAIMessages(messages)],
        ...(tools.length > 0 ? { tools: ollamaTools(tools) } : {}),
      });
    } catch (error) {
      if (error instanceof ProviderError) throw asCloudError(error);
      throw cloudError('request-too-large');
    }
    if (Buffer.byteLength(body, 'utf8') > this.#maxRequestBytes) throw cloudError('request-too-large');

    const text = await this.#request('POST', '/chat/completions', body, signal);
    const result = parseChatCompletion(text, this.#maxResponseChars);
    if (result.kind === 'final') onText?.(result.text);
    return result;
  }

  /** GET /limits (Coarena): today's budget. Fields the server does not send stay undefined. */
  async limits(signal: AbortSignal = AbortSignal.timeout(10_000)): Promise<CloudLimits> {
    const text = await this.#request('GET', '/limits', undefined, signal);
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw cloudError('malformed-response');
    }
    const data = isRecord(payload) && isRecord(payload.data) ? payload.data : {};
    const today = isRecord(data.today) ? data.today : {};
    const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
    const rpm = Object.entries(data).find(([key, value]) => key.startsWith('requests_per_minute') && typeof value === 'number')?.[1];
    const fields: Record<string, unknown> = {
      free: typeof data.free === 'boolean' ? data.free : undefined,
      usdPerDay: num(data.usd_per_day),
      leftUsdToday: num(today.left_usd),
      requestsPerMinute: num(rpm),
      concurrency: num(data.concurrency),
    };
    return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as CloudLimits;
  }

  async #request(method: 'GET' | 'POST', path: string, body: string | undefined, callerSignal: AbortSignal): Promise<string> {
    const signal = AbortSignal.any([callerSignal, AbortSignal.timeout(this.#timeoutMs)]);
    let response: Response;
    try {
      response = await this.#fetch(new URL(`${this.#baseUrl}${path}`), {
        method,
        headers: {
          authorization: `Bearer ${this.#apiKey()}`,
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        redirect: 'error',
        signal,
        ...(body === undefined ? {} : { body }),
      });
    } catch {
      if (callerSignal.aborted) throw cloudError('cancelled');
      throw cloudError('unavailable');
    }
    let text: string;
    try {
      text = await readBoundedBody(response, this.#maxResponseBytes, signal);
    } catch (error) {
      if (callerSignal.aborted) throw cloudError('cancelled');
      if (error instanceof ProviderError && error.code === 'response-too-large') throw asCloudError(error);
      throw cloudError('unavailable');
    }
    if (!response.ok) throw cloudError(errorCodeFor(response.status, text));
    return text;
  }
}

/** HTTP status (and the server's error code, read but never repeated) → a provider error code. */
export function errorCodeFor(status: number, body: string): 'quota' | 'unavailable' | 'model-not-found' | 'http-error' {
  if (status === 429 || /"insufficient_quota"/u.test(body)) return 'quota';
  if (status >= 500 || /"upstream_capacity"/u.test(body)) return 'unavailable';
  if (status === 404) return 'model-not-found';
  return 'http-error';
}

/** Session messages in the OpenAI wire format; tool results are paired with their calls in order. */
export function openAIMessages(messages: readonly SessionMessage[]): Record<string, unknown>[] {
  const pending: string[] = [];
  return messages.map((message, index) => {
    if (message.role === 'assistant' && message.kind === 'tool-call') {
      const calls = message.toolCalls.map((call, callIndex) => {
        const id = `call_${index}_${callIndex}`;
        pending.push(id);
        return { id, type: 'function', function: { name: call.toolId, arguments: JSON.stringify(call.arguments) } };
      });
      return { role: 'assistant', content: message.content, tool_calls: calls };
    }
    if (message.role === 'tool') {
      return { role: 'tool', tool_call_id: pending.shift() ?? `call_${index}`, content: message.content };
    }
    if (message.role === 'user') {
      // Pictures are never sent; the turn context, when any, goes ahead of the words.
      return { role: 'user', content: message.context === undefined ? message.content : `${message.context}\n\n${message.content}` };
    }
    return { role: 'assistant', content: message.content };
  });
}

/** Validates and bounds a /chat/completions reply. */
export function parseChatCompletion(text: string, maxChars: number): ProviderResponse {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw cloudError('malformed-response');
  }
  const choice = isRecord(payload) && Array.isArray(payload.choices) ? payload.choices[0] : undefined;
  const message = isRecord(choice) && isRecord(choice.message) ? choice.message : undefined;
  if (!message || (message.role !== undefined && message.role !== 'assistant')) throw cloudError('malformed-response');
  const raw = message.content ?? '';
  if (typeof raw !== 'string') throw cloudError('malformed-response');
  if (raw.length > maxChars) throw cloudError('response-too-large');
  const content = stripThinking(raw);
  const toolCalls = message.tool_calls;
  if (Array.isArray(toolCalls) && toolCalls.length > 0) {
    if (toolCalls.length > 10) throw cloudError('malformed-response');
    const calls = toolCalls.map(call => {
      const fn = isRecord(call) && isRecord(call.function) ? call.function : undefined;
      if (!fn || typeof fn.name !== 'string' || !TOOL_NAME.test(fn.name)) throw cloudError('malformed-response');
      let args: unknown = fn.arguments ?? {};
      if (typeof args === 'string') {
        if (args.length > maxChars) throw cloudError('response-too-large');
        try {
          args = args.trim() === '' ? {} : JSON.parse(args);
        } catch {
          throw cloudError('malformed-response');
        }
      }
      if (!isToolArguments(args)) throw cloudError('malformed-response');
      return { toolId: fn.name, arguments: args };
    });
    return { kind: 'tool-calls', content, calls };
  }
  if (content.trim() === '') throw cloudError('malformed-response');
  return { kind: 'final', text: content };
}
