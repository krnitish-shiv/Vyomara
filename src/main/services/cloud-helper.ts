/**
 * The owner's switch for the opt-in cloud helper (ADR-0035), kept in
 * `cloud.json` next to `permissions.json`. Off by default and off when the
 * file is missing or unreadable. The key never comes from or goes to this
 * file: it is read from COARENA_API_KEY at startup (`coarenaHelper`), and the
 * renderer only learns whether it is present.
 *
 * Flipping the switch changes the delegate roster (Badal joins), so the tool
 * text changes; that happens only here, on the owner's visible choice, and the
 * caller re-primes the model afterwards. Between flips the roster is static.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { CloudHelperConfig } from '../../config/config.ts';
import { OpenAICompatibleProvider, type CloudLimits } from '../../engines/llm/index.ts';

export interface CloudHelperView {
  readonly enabled: boolean;
  /** Whether COARENA_API_KEY is set; the key itself never leaves the main process. */
  readonly keyPresent: boolean;
  /** Today's free allowance left, in US dollars, when on and the service said so. */
  readonly leftUsdToday?: number;
}

export type FetchCloudLimits = (helper: CloudHelperConfig, signal: AbortSignal) => Promise<CloudLimits>;

/** The allowance line is a hint, not a meter: ask the service at most every five minutes. */
export const LIMITS_CACHE_MS = 5 * 60_000;

const fetchLimitsFromService: FetchCloudLimits = (helper, signal) => new OpenAICompatibleProvider({
  id: helper.service,
  baseUrl: helper.baseUrl,
  model: helper.models[0] ?? 'unused',
  apiKey: helper.apiKey,
  timeoutMs: 10_000,
}).limits(signal);

export class CloudHelperService {
  #enabled = false;
  #helper: CloudHelperConfig | undefined;
  #limits: { readonly at: number; readonly left: number | undefined } | undefined;
  readonly #path: string;
  readonly #fetchLimits: FetchCloudLimits;
  readonly #now: () => number;

  constructor(path: string, options: { readonly fetchLimits?: FetchCloudLimits; readonly now?: () => number } = {}) {
    this.#path = path;
    this.#fetchLimits = options.fetchLimits ?? fetchLimitsFromService;
    this.#now = options.now ?? Date.now;
  }

  /** Reads the saved switch; `helper` is the Coarena setup from the environment (undefined without a key). */
  async load(helper: CloudHelperConfig | undefined): Promise<void> {
    this.#helper = helper;
    try {
      const value: unknown = JSON.parse(await readFile(this.#path, 'utf8'));
      this.#enabled = typeof value === 'object' && value !== null && (value as { enabled?: unknown }).enabled === true;
    } catch {
      this.#enabled = false;
    }
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  /** The helper a desktop request may use: only when the owner turned it on and a key exists. */
  activeHelper(): CloudHelperConfig | undefined {
    return this.#enabled ? this.#helper : undefined;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true, mode: 0o700 });
    const temporaryPath = `${this.#path}.tmp`;
    await writeFile(temporaryPath, JSON.stringify({ enabled }, null, 2), { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, this.#path);
    this.#enabled = enabled;
    this.#limits = undefined;
  }

  async view(): Promise<CloudHelperView> {
    const left = await this.#leftToday();
    return {
      enabled: this.#enabled,
      keyPresent: this.#helper !== undefined,
      ...(left === undefined ? {} : { leftUsdToday: left }),
    };
  }

  /** GET /limits, cached; any failure is quiet (no line), and the key is never logged. */
  async #leftToday(): Promise<number | undefined> {
    const helper = this.activeHelper();
    if (!helper) return undefined;
    const now = this.#now();
    if (this.#limits && now - this.#limits.at < LIMITS_CACHE_MS) return this.#limits.left;
    let left: number | undefined;
    try {
      left = (await this.#fetchLimits(helper, AbortSignal.timeout(10_000))).leftUsdToday;
    } catch {
      left = undefined;
    }
    this.#limits = { at: now, left };
    return left;
  }
}
