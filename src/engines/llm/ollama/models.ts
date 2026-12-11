/** Ollama model management: the installed list (`/api/tags`), details (`/api/show`), pull and delete. */
import {
  ProviderError,
  type FetchImplementation,
  type InstalledModel,
  type ModelDetails,
  type ModelPullProgress,
} from '../provider.ts';
import { readBoundedBody } from './stream.ts';
import { isRecord } from './wire.ts';

/** Download a model with `ollama pull`, reporting progress. */
export async function pullOllamaModel(
  fetchImplementation: FetchImplementation,
  baseUrl: string,
  name: string,
  onProgress: (progress: ModelPullProgress) => void,
  signal: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImplementation(new URL(`${baseUrl}/api/pull`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      redirect: 'error',
      signal,
      body: JSON.stringify({ model: name, stream: true }),
    });
  } catch {
    if (signal.aborted) throw new ProviderError('cancelled');
    throw new ProviderError('unavailable');
  }
  if (!response.ok || !response.body) {
    throw new ProviderError(response.status === 404 || response.status === 500 ? 'model-not-found' : 'http-error');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      let newline = pending.indexOf('\n');
      while (newline !== -1) {
        const line = pending.slice(0, newline).trim();
        pending = pending.slice(newline + 1);
        newline = pending.indexOf('\n');
        if (line === '') continue;
        let event: unknown;
        try {
          event = JSON.parse(line);
        } catch {
          throw new ProviderError('malformed-response');
        }
        if (!isRecord(event)) continue;
        if (typeof event.error === 'string') throw new ProviderError('model-not-found');
        if (typeof event.status === 'string') {
          onProgress({
            status: event.status.slice(0, 200),
            ...(typeof event.completed === 'number' ? { completed: event.completed } : {}),
            ...(typeof event.total === 'number' ? { total: event.total } : {}),
          });
        }
      }
    }
  } catch (error) {
    if (signal.aborted) throw new ProviderError('cancelled');
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Models installed in the local Ollama service. */
export async function readInstalledModels(
  fetchImplementation: FetchImplementation,
  tagsEndpoint: URL,
  maxResponseBytes: number,
): Promise<readonly InstalledModel[]> {
  const signal = AbortSignal.timeout(3_000);
  let response: Response;
  try {
    response = await fetchImplementation(tagsEndpoint, {
      method: 'GET',
      redirect: 'error',
      signal,
    });
  } catch {
    throw new ProviderError('unavailable');
  }

  if (!response.ok) throw new ProviderError('http-error');

  let body: string;
  try {
    body = await readBoundedBody(response, maxResponseBytes, signal);
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError('unavailable');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new ProviderError('malformed-response');
  }
  if (!isRecord(payload) || !Array.isArray(payload.models) || payload.models.length > 10_000) {
    throw new ProviderError('malformed-response');
  }
  const models: InstalledModel[] = [];
  for (const model of payload.models) {
    if (
      !isRecord(model) ||
      typeof model.name !== 'string' ||
      model.name.trim() === '' ||
      model.name.length > 512
    ) {
      throw new ProviderError('malformed-response');
    }
    const details = isRecord(model.details) ? model.details : {};
    models.push({
      name: model.name,
      ...(typeof model.size === 'number' ? { sizeBytes: model.size } : {}),
      ...(typeof details.parameter_size === 'string' ? { parameterSize: details.parameter_size } : {}),
      ...(typeof details.family === 'string' ? { family: details.family } : {}),
    });
  }
  return models;
}

/** Capabilities ("tools", "thinking", "vision", …) and maximum context length of an installed model. */
export async function showOllamaModel(
  fetchImplementation: FetchImplementation,
  baseUrl: string,
  name: string,
): Promise<ModelDetails> {
  try {
    const response = await fetchImplementation(new URL(`${baseUrl}/api/show`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
      body: JSON.stringify({ model: name }),
    });
    if (!response.ok) return { capabilities: [] };
    const payload: unknown = await response.json();
    if (!isRecord(payload)) return { capabilities: [] };
    const capabilities = Array.isArray(payload.capabilities)
      ? payload.capabilities.filter((item): item is string => typeof item === 'string')
      : [];
    const info = isRecord(payload.model_info) ? payload.model_info : {};
    const contextLength = Object.entries(info)
      .find(([key, value]) => key.endsWith('.context_length') && typeof value === 'number')?.[1];
    return {
      capabilities,
      ...(typeof contextLength === 'number' ? { contextLength } : {}),
    };
  } catch {
    return { capabilities: [] };
  }
}

/** Remove an installed model from Ollama to free disk space. */
export async function deleteOllamaModel(fetchImplementation: FetchImplementation, baseUrl: string, name: string): Promise<void> {
  let response: Response;
  try {
    response = await fetchImplementation(new URL(`${baseUrl}/api/delete`), {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ model: name }),
    });
  } catch {
    throw new ProviderError('unavailable');
  }
  await response.body?.cancel().catch(() => undefined);
  if (response.status === 404) throw new ProviderError('model-not-found');
  if (!response.ok) throw new ProviderError('http-error');
}

export function withoutDefaultTag(model: string): string {
  const normalized = model.toLowerCase();
  return normalized.endsWith(':latest') ? normalized.slice(0, -':latest'.length) : normalized;
}
