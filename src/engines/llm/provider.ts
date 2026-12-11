/** The model port every engine implements, and its typed errors. */
import type { SessionMessage } from '../../session/session.ts';
import type { ModelToolDefinition } from '../../core/contracts/tool.ts';

/** What one model call cost, when the engine reports it (Ollama's done line). Counts and times only. */
export interface ProviderUsage {
  readonly promptTokens: number;
  readonly outputTokens: number;
  /** Prefill time: reading the prompt (high on a prefix-cache miss). */
  readonly prefillMs?: number;
  /** Decode time: writing the reply. */
  readonly decodeMs?: number;
}

export type ProviderResponse =
  | { readonly kind: 'final'; readonly text: string; readonly usage?: ProviderUsage }
  | {
    readonly kind: 'tool-calls';
    readonly usage?: ProviderUsage;
    readonly content?: string;
    readonly calls: readonly {
      readonly toolId: string;
      readonly arguments: Readonly<Record<string, unknown>>;
    }[];
  };

export interface ModelProvider {
  readonly id: string;
  complete(
    messages: readonly SessionMessage[],
    signal: AbortSignal,
    tools?: readonly ModelToolDefinition[],
    onText?: (text: string) => void,
    system?: string,
  ): Promise<unknown>;
  /** False when the model cannot call tools; the agent then runs chat-only. */
  supportsTools?(): Promise<boolean>;
  /** True when the model can see images (Ollama "vision" capability). */
  supportsVision?(): Promise<boolean>;
  /** Read this system prompt and tool list ahead of the first request (prompt caching). Best effort. */
  prime?(system: string, tools: readonly ModelToolDefinition[], signal: AbortSignal): Promise<void>;
}

export interface InstalledModel {
  readonly name: string;
  readonly sizeBytes?: number;
  readonly parameterSize?: string;
  readonly family?: string;
}

export interface ModelDetails {
  readonly capabilities: readonly string[];
  readonly contextLength?: number;
}

export interface ModelPullProgress {
  readonly status: string;
  readonly completed?: number;
  readonly total?: number;
}

export type ProviderErrorCode =
  | 'unavailable'
  | 'model-not-found'
  | 'http-error'
  | 'malformed-response'
  | 'response-too-large'
  | 'request-too-large'
  | 'quota'
  | 'cancelled';

const providerErrorMessages: Record<ProviderErrorCode, string> = {
  unavailable: 'Ollama is unavailable. Start the local Ollama service and try again.',
  'model-not-found': 'The configured Ollama model is not installed. Pull the model locally and try again.',
  'http-error': 'Ollama returned an HTTP error. Check the local service and model configuration.',
  'malformed-response': 'Ollama returned an invalid response. Check the local Ollama version and retry.',
  'response-too-large': 'Ollama response exceeded the configured safety limit.',
  'request-too-large': 'Ollama request exceeded the configured safety limit.',
  quota: 'The cloud model refused the request: its free quota or rate limit is used up for now.',
  cancelled: 'Ollama request was cancelled.',
};

/** The same codes for the opt-in cloud helper (ADR-0035): never blame Ollama for a cloud failure. */
const cloudErrorMessages: Record<ProviderErrorCode, string> = {
  unavailable: 'The cloud model is unavailable right now.',
  'model-not-found': 'The cloud model was not found.',
  'http-error': 'The cloud model returned an HTTP error.',
  'malformed-response': 'The cloud model returned an invalid response.',
  'response-too-large': 'The cloud model response exceeded the configured safety limit.',
  'request-too-large': 'The cloud model request exceeded the configured safety limit.',
  quota: 'The cloud model refused the request: its free quota or rate limit is used up for now.',
  cancelled: 'The cloud model request was cancelled.',
};

/** Which engine failed; it only picks the message. Ollama is the default and its messages are fixed. */
export type ProviderEngine = 'ollama' | 'cloud';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly engine: ProviderEngine;

  constructor(code: ProviderErrorCode, engine: ProviderEngine = 'ollama') {
    super(engine === 'cloud' ? cloudErrorMessages[code] : providerErrorMessages[code]);
    this.name = 'ProviderError';
    this.code = code;
    this.engine = engine;
  }
}

export type FetchImplementation = typeof fetch;
