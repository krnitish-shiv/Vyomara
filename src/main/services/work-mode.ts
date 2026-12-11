/**
 * The owner's work mode (spec §9.2), kept in `mode.json` next to `cloud.json`.
 * Normal ("Voice + work") by default and when the file is missing or
 * unreadable; the environment's VYOM_MODE is the default before the owner
 * ever switches. Requests read it through `desktopConfigFor` (`mode`), so the
 * model, its context and the talker follow the switch.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isModeId, MODE_MEMORY_GB, modeLabel, withMode, type ModeId } from '../../app/application.ts';
import type { AppConfig } from '../../config/config.ts';
import type { DesktopWorkMode } from '../../desktop/contracts.ts';

export class WorkModeService {
  #mode: ModeId = 'normal';
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  /** Reads the saved mode; `fallback` (VYOM_MODE) applies when nothing was saved. */
  async load(fallback: ModeId = 'normal'): Promise<void> {
    try {
      const value: unknown = JSON.parse(await readFile(this.#path, 'utf8'));
      const mode = typeof value === 'object' && value !== null ? (value as { mode?: unknown }).mode : undefined;
      this.#mode = isModeId(mode) ? mode : fallback;
    } catch {
      this.#mode = fallback;
    }
  }

  get mode(): ModeId {
    return this.#mode;
  }

  async save(mode: ModeId): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true, mode: 0o700 });
    const temporaryPath = `${this.#path}.tmp`;
    await writeFile(temporaryPath, JSON.stringify({ mode }, null, 2), { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, this.#path);
    this.#mode = mode;
  }

  /** What the Models panel shows for `config` (the config before the mode is applied). */
  view(config: AppConfig): DesktopWorkMode {
    const moded = withMode({ ...config, mode: this.#mode });
    return {
      mode: this.#mode,
      label: modeLabel(this.#mode),
      model: moded.ollamaModel,
      contextTokens: moded.ollamaNumCtx,
      deepModel: config.deepModel,
      memoryGb: MODE_MEMORY_GB[this.#mode],
    };
  }
}
