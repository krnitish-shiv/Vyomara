/**
 * The owner's Shortcuts through Apple's `shortcuts` command. The name is one
 * argument in an argv array (no shell, no script text), after `--` so it can
 * never be read as an option. Output is bounded; a run is stopped after a
 * minute. See ADR-0039.
 */
import { MAX_SHORTCUT_OUTPUT, MAX_SHORTCUTS, type ShortcutList, type ShortcutRun, type ShortcutsPort } from '../../core/shortcuts.ts';
import { runProcess, type RunProcess } from './process.ts';

const SHORTCUTS = '/usr/bin/shortcuts';
/** Bytes of `shortcuts list` read; plenty for MAX_SHORTCUTS names. */
const LIST_BYTES = 64_000;
const RUN_TIMEOUT_MS = 60_000;

export class MacShortcuts implements ShortcutsPort {
  readonly #run: RunProcess;

  constructor(run: RunProcess = runProcess) {
    this.#run = run;
  }

  async list(signal: AbortSignal): Promise<ShortcutList> {
    const result = await this.#run(SHORTCUTS, ['list'], signal, { timeoutMs: 15_000, maxBytes: LIST_BYTES });
    if (result.code !== 0) throw new Error('shortcuts list failed');
    const lines = result.stdout.split('\n').map(line => line.trim()).filter(line => line !== '');
    // A cut final line may be half a name.
    if (result.truncated) lines.pop();
    return { names: lines.slice(0, MAX_SHORTCUTS), truncated: result.truncated || lines.length > MAX_SHORTCUTS };
  }

  async run(name: string, signal: AbortSignal): Promise<ShortcutRun> {
    const result = await this.#run(SHORTCUTS, ['run', '--', name], signal, { timeoutMs: RUN_TIMEOUT_MS, maxBytes: MAX_SHORTCUT_OUTPUT });
    if (result.code !== 0) throw new Error('shortcut failed');
    return { output: result.stdout.trim(), truncated: result.truncated };
  }
}
