/** IPC contract: Models, work mode, the cloud helper switch, provider and engine status. */

/** The opt-in cloud helper switch (ADR-0035). The key itself never reaches the renderer. */
export interface DesktopCloudHelper {
  readonly enabled: boolean;
  readonly keyPresent: boolean;
  /** Today's free allowance left in US dollars, when on and known. */
  readonly leftUsdToday?: number;
}

/**
 * The work mode (spec §9.2): `normal` (Voice + work) or `deep` (Deep work:
 * the bigger model, pinned 16k context, no talker). Switched only by the owner.
 */
export interface DesktopWorkMode {
  readonly mode: 'normal' | 'deep';
  readonly label: string;
  /** The worker model and its context in the current mode. */
  readonly model: string;
  readonly contextTokens: number;
  /** The Deep-work model tag (VYOM_DEEP_MODEL). */
  readonly deepModel: string;
  /** Estimated memory the mode keeps loaded on a 24 GB Mac, in GB. */
  readonly memoryGb: number;
}

export interface DesktopModelInfo {
  readonly name: string;
  readonly sizeBytes?: number;
  readonly parameterSize?: string;
  readonly family?: string;
  /** e.g. "completion", "tools", "thinking", "vision". */
  readonly capabilities: readonly string[];
  /** The model's maximum context window in tokens, when Ollama reports it. */
  readonly contextLength?: number;
}

export interface DesktopModelSettings {
  readonly numCtx: number;
  readonly think: boolean;
}

export interface DesktopModelList {
  /** False when the local Ollama service is not running. */
  readonly available: boolean;
  readonly current: string;
  readonly models: readonly DesktopModelInfo[];
  readonly settings: DesktopModelSettings;
}

export interface DesktopModelPullProgress {
  readonly model: string;
  readonly status: string;
  readonly completed?: number;
  readonly total?: number;
}

export interface DesktopProviderStatus {
  readonly provider: 'ollama' | 'placeholder';
  readonly model: string;
  readonly contextTokens: number;
  /** A task's budget (spec §7.3): tool calls and wall-clock seconds. */
  readonly budget?: { readonly toolCalls: number; readonly wallSeconds: number };
}

export interface DesktopEngineStatus {
  readonly ollama: 'up' | 'down';
  readonly loaded: readonly { readonly name: string; readonly gb: number; readonly contextTokens?: number }[];
  readonly totalGb: number;
  readonly usedGb: number;
  readonly breakers: readonly { readonly label: string; readonly state: 'closed' | 'open' | 'half-open' }[];
}
