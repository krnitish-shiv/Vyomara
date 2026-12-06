/**
 * Modes (spec §9.2): which models are loaded for the kind of work at hand.
 * A switch is explicit and visible (the owner's Models panel, or VYOM_MODE in
 * the CLI), never decided per request, because each switch costs one model
 * load and changes the cached prompt prefix.
 *
 * - normal ("Voice + work", the default): today's worker and context, plus the talker.
 * - deep ("Deep work"): the bigger deep model with its pinned 16k context;
 *   no talker. Worker and talker are unloaded first so the deep model fits.
 *
 * `withMode` is the one place a config is turned into the mode's config, so
 * requests, priming and warm-up all agree on the model and `num_ctx`.
 */
import type { AppConfig } from '../config/config.ts';

export type ModeId = 'normal' | 'deep';

export const MODE_IDS: readonly ModeId[] = ['normal', 'deep'];

/** Pinned context of the deep model; the Modelfile (scripts/modelfiles/vyom-deep.Modelfile) pins the same. */
export const DEEP_NUM_CTX = 16_384;

export interface ModeProfile {
  readonly id: ModeId;
  /** What the owner sees: "Voice + work" or "Deep work". */
  readonly label: string;
  readonly workerModel: string;
  readonly numCtx: number;
  /** The talker answers small talk in this mode. */
  readonly talker: boolean;
}

export function isModeId(value: unknown): value is ModeId {
  return value === 'normal' || value === 'deep';
}

export function modeLabel(mode: ModeId): string {
  return mode === 'deep' ? 'Deep work' : 'Voice + work';
}

/** The models and context a mode uses, for a configuration in normal mode. */
export function modeProfile(config: AppConfig, mode: ModeId): ModeProfile {
  if (mode === 'deep') {
    return { id: 'deep', label: modeLabel('deep'), workerModel: config.deepModel, numCtx: DEEP_NUM_CTX, talker: false };
  }
  return { id: 'normal', label: modeLabel('normal'), workerModel: config.ollamaModel, numCtx: config.ollamaNumCtx, talker: config.talkerModel !== undefined };
}

/**
 * The config a request runs with in `config.mode`. Normal (or no mode) returns
 * the config unchanged, so today's behaviour holds. Deep swaps the worker for
 * the deep model at its pinned context and turns the talker off. Idempotent.
 */
export function withMode(config: AppConfig): AppConfig {
  if (config.mode !== 'deep' || config.provider !== 'ollama') return config;
  if (config.ollamaModel === config.deepModel && config.talkerModel === undefined && config.ollamaNumCtx === DEEP_NUM_CTX) return config;
  const { talkerModel: _talker, ...rest } = config;
  return { ...rest, ollamaModel: config.deepModel, ollamaNumCtx: DEEP_NUM_CTX };
}

/** Engine operations a switch needs; real ones talk to Ollama, tests pass fakes. */
export interface ModeEngine {
  installed(model: string): Promise<boolean>;
  unload(model: string): Promise<void>;
  /** Loads `model` with `numCtx` (an empty request), so the first message does not wait. */
  load(model: string, numCtx: number): Promise<void>;
}

export type ModeSwitchResult =
  | { readonly ok: true; readonly from: ModeId; readonly to: ModeId; readonly unloaded: readonly string[]; readonly loaded: readonly string[] }
  | { readonly ok: false; readonly reason: 'not-installed' | 'load-failed'; readonly model: string };

/**
 * Switches from one mode to another: unload what the new mode does not use,
 * then load exactly one worker model (the talker of normal mode loads with
 * the usual warm-up). A deep model that is not installed refuses the switch.
 */
export async function switchModels(config: AppConfig, from: ModeId, to: ModeId, engine: ModeEngine): Promise<ModeSwitchResult> {
  const before = modeProfile(config, from);
  const after = modeProfile(config, to);
  if (from === to) return { ok: true, from, to, unloaded: [], loaded: [] };
  if (!await engine.installed(after.workerModel)) return { ok: false, reason: 'not-installed', model: after.workerModel };
  const unload = new Set<string>();
  if (before.workerModel !== after.workerModel) unload.add(before.workerModel);
  if (before.talker && !after.talker && config.talkerModel !== undefined) unload.add(config.talkerModel);
  for (const model of unload) {
    try {
      await engine.unload(model);
    } catch {
      // Ollama frees it after keep_alive anyway; the switch still goes on.
    }
  }
  try {
    await engine.load(after.workerModel, after.numCtx);
  } catch {
    return { ok: false, reason: 'load-failed', model: after.workerModel };
  }
  return { ok: true, from, to, unloaded: [...unload], loaded: [after.workerModel] };
}
