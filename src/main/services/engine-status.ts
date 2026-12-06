/**
 * What the Saltanat page shows about the engines (code-organisation §5.3,
 * spec §9–10): whether Ollama answers, what it holds in memory against this
 * Mac's RAM, the work mode, and each engine's circuit breaker. Read-only; the
 * key names and URLs inside breaker ids never reach the window.
 */
import { totalmem } from 'node:os';
import type { AppConfig } from '../../config/config.ts';
import { breakerStates, type BreakerState } from '../../engines/breaker.ts';
import { loadedModels, type LoadedModel } from '../../engines/residency.ts';

export interface EngineStatusView {
  readonly ollama: 'up' | 'down';
  readonly loaded: readonly { readonly name: string; readonly gb: number; readonly contextTokens?: number }[];
  /** This Mac's memory, in GB. */
  readonly totalGb: number;
  /** What Ollama holds, in GB. */
  readonly usedGb: number;
  readonly breakers: readonly { readonly label: string; readonly state: BreakerState }[];
}

/** "ollama:http://…:deep" → "Deep worker"; "cloud:https://…:model" → "Cloud: model". */
export function breakerLabel(engine: string): string {
  if (engine.startsWith('ollama-talker:')) return 'Talker';
  if (engine.startsWith('cloud:')) return `Cloud: ${engine.split(':').at(-1) ?? 'model'}`;
  if (engine.startsWith('ollama:')) {
    const lane = engine.match(/:(\w+)$/u)?.[1];
    return lane && !/^\d+$/u.test(lane) ? `${lane[0]!.toUpperCase()}${lane.slice(1)} worker` : 'Worker';
  }
  return 'Engine';
}

const gb = (bytes: number): number => Math.round((bytes / 1e9) * 10) / 10;

export async function engineStatus(
  config: AppConfig,
  options: { readonly loaded?: (baseUrl: string) => Promise<readonly LoadedModel[]>; readonly totalBytes?: number } = {},
): Promise<EngineStatusView> {
  let loaded: readonly LoadedModel[] = [];
  let ollama: 'up' | 'down' = 'up';
  try {
    loaded = await (options.loaded ?? loadedModels)(config.ollamaBaseUrl);
  } catch {
    ollama = 'down';
  }
  return {
    ollama,
    loaded: loaded.map(model => ({ name: model.name, gb: gb(model.vramBytes), ...(model.contextLength ? { contextTokens: model.contextLength } : {}) })),
    totalGb: gb(options.totalBytes ?? totalmem()),
    usedGb: gb(loaded.reduce((sum, model) => sum + model.vramBytes, 0)),
    breakers: breakerStates().map(({ engine, state }) => ({ label: breakerLabel(engine), state })),
  };
}
