/**
 * The mode switch (spec §9.2) for the desktop and the CLI: unload what the
 * new mode does not use, load its worker once, and record the switch in the
 * ledger (a one-step task "Mode: Deep work" with a `mode.switched` event), so
 * every switch is visible. The caller persists the choice and re-primes.
 */
import type { AppConfig } from '../config/config.ts';
import { LedgerStore, TaskLedger } from '../empire/ledger/index.ts';
import { OllamaProvider } from '../engines/llm/index.ts';
import { modeLabel, modeProfile, switchModels, type ModeEngine, type ModeId, type ModeSwitchResult } from '../engines/modes.ts';

export { isModeId, MODE_IDS, modeLabel, modeProfile, withMode, type ModeId, type ModeSwitchResult } from '../engines/modes.ts';
export { MODE_MEMORY_GB } from '../empire/governance/resources.ts';

/** The real engine: Ollama on the configured loopback URL. */
export function ollamaModeEngine(config: AppConfig): ModeEngine {
  const at = (model: string, numCtx?: number): OllamaProvider => new OllamaProvider({
    baseUrl: config.ollamaBaseUrl,
    model,
    ...(numCtx === undefined ? {} : { numCtx }),
  });
  return {
    installed: async model => (await at(model).checkModelAvailability()) === 'installed',
    unload: model => at(model).unload(AbortSignal.timeout(5_000)),
    load: (model, numCtx) => at(model, numCtx).warmUp(AbortSignal.timeout(180_000)),
  };
}

/**
 * Switches `config` (the config before `withMode`) from one mode to the other.
 * A missing deep model refuses the switch with an honest message; Ollama being
 * down refuses it too. Never throws for those: the result says why.
 */
export async function switchMode(
  config: AppConfig,
  from: ModeId,
  to: ModeId,
  twin: string,
  engine: ModeEngine = ollamaModeEngine(config),
): Promise<ModeSwitchResult> {
  let result: ModeSwitchResult;
  try {
    result = await switchModels(config, from, to, engine);
  } catch {
    result = { ok: false, reason: 'load-failed', model: modeProfile(config, to).workerModel };
  }
  recordSwitch(config, twin, from, to, result);
  return result;
}

/** What the owner reads when a switch is refused. */
export function modeSwitchError(result: Extract<ModeSwitchResult, { ok: false }>): string {
  return result.reason === 'not-installed'
    ? `The model “${result.model}” is not installed. For Deep work, create it with pnpm setup:modelfiles (or set VYOM_DEEP_MODEL), then try again.`
    : `The model “${result.model}” could not be loaded. Check that Ollama is running, then try again.`;
}

function recordSwitch(config: AppConfig, twin: string, from: ModeId, to: ModeId, result: ModeSwitchResult): void {
  let store: LedgerStore;
  try {
    store = new LedgerStore(config.dataDirectory);
  } catch {
    return;
  }
  const ledger = TaskLedger.start(store, { twin, text: `Mode: ${modeLabel(to)}` });
  if (!ledger) return;
  if (result.ok) {
    ledger.note('mode.switched', { from, to, unloaded: result.unloaded, loaded: result.loaded });
    ledger.finish({ kind: 'completed' });
  } else {
    ledger.note('mode.switch_failed', { from, to, reason: result.reason, model: result.model });
    ledger.finish({ kind: 'failed', code: `mode-${result.reason}` });
  }
}
