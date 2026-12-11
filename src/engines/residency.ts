/**
 * Which models Ollama has loaded right now (`/api/ps`), for the resources
 * governor (spec §9): a voice session must never reload the worker, so the
 * talker and the worker have to fit in memory together.
 */
export interface LoadedModel {
  readonly name: string;
  /** Bytes held in (unified) GPU memory. */
  readonly vramBytes: number;
  readonly contextLength?: number;
  readonly expiresAt?: string;
}

export async function loadedModels(baseUrl: string, signal: AbortSignal = AbortSignal.timeout(3_000)): Promise<readonly LoadedModel[]> {
  const response = await fetch(new URL('/api/ps', baseUrl), { signal });
  if (!response.ok) return [];
  const body = await response.json() as { models?: unknown };
  if (!Array.isArray(body.models)) return [];
  return body.models.flatMap((raw: unknown) => {
    if (typeof raw !== 'object' || raw === null) return [];
    const m = raw as Record<string, unknown>;
    if (typeof m.name !== 'string') return [];
    return [{
      name: m.name,
      vramBytes: typeof m.size_vram === 'number' ? m.size_vram : 0,
      ...(typeof m.context_length === 'number' ? { contextLength: m.context_length } : {}),
      ...(typeof m.expires_at === 'string' ? { expiresAt: m.expires_at } : {}),
    }];
  });
}

/** One line per loaded model, e.g. "qwen3:14b 14.4 GB ctx 32768". */
export function describeResidency(models: readonly LoadedModel[]): string {
  if (models.length === 0) return 'nothing loaded';
  return models.map(m => `${m.name} ${(m.vramBytes / 1e9).toFixed(1)} GB${m.contextLength ? ` ctx ${m.contextLength}` : ''}`).join(', ');
}
