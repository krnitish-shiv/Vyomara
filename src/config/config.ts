import { isAbsolute, join } from 'node:path';
import { homedir } from 'node:os';
import { cloudBaseUrl } from '../engines/llm/index.ts';

export interface AppConfig {
  readonly provider: 'ollama' | 'placeholder';
  readonly ollamaBaseUrl: string;
  readonly ollamaModel: string;
  /** Context window requested from Ollama, in tokens. */
  readonly ollamaNumCtx: number;
  /** Whether thinking-capable models should reason before answering. */
  readonly ollamaThink: boolean;
  /**
   * Spec §9.2 mode: absent or 'normal' = Voice + work (today's models), 'deep' =
   * Deep work (the deep model, pinned 16k context, no talker; see engines/modes.ts).
   * VYOM_MODE in the CLI; the desktop's owner switch in the Models panel.
   */
  readonly mode?: 'normal' | 'deep';
  /** The Deep-work model (VYOM_DEEP_MODEL); default `vyom-deep`, made by pnpm setup:modelfiles (scripts/modelfiles/create.mjs). */
  readonly deepModel: string;
  /** Small fast model for chit-chat (ADR-0034); undefined turns the talker off. */
  readonly talkerModel?: string;
  /** Optional SearXNG instance used by web_search (JSON format must be enabled). */
  readonly searxngUrl: string | undefined;
  readonly filesystemAllowedRoots: readonly string[];
  readonly dataDirectory: string;
  readonly maxAgentIterations: number;
  readonly maxToolCalls: number;
  /** Wall-clock budget of one interactive task, in seconds (spec §7.3: 10 min). VYOM_TASK_WALL_SECONDS. */
  readonly taskWallSeconds: number;
  readonly requestTimeoutMs: number;
  readonly toolTimeoutMs: number;
  readonly maxInputChars: number;
  readonly maxToolOutputChars: number;
  readonly maxToolInputChars: number;
  readonly commandTimeoutMs: number;
  readonly maxResponseChars: number;
  readonly maxFileBytes: number;
  readonly maxDirectoryEntries: number;
  readonly maxTreeDepth: number;
  /**
   * The opt-in cloud helper (ADR-0035): set only when VYOM_CLOUD_HELPER=coarena
   * and COARENA_API_KEY are both present. Absent means no cloud call can happen.
   */
  readonly cloudHelper?: CloudHelperConfig;
  /**
   * The memory write pipeline (spec §4.4) after each turn: absent = off (the
   * default), 'rules' = deterministic reconcile, 'judge' = plus a model
   * judgement. VYOM_MEMORY_AUTOWRITE=on|judge|off.
   */
  readonly memoryAutoWrite?: 'rules' | 'judge';
  /**
   * The model steps of the background jobs (nightly reflection, diary prose,
   * invented daily events): absent = off (the default), so the jobs use their
   * deterministic fallbacks and never load a model at night. VYOM_NIGHTLY_MODEL=on|off.
   */
  readonly nightlyModel?: true;
  /**
   * The knowledge index (spec §4.3, §9.1): memory items get embeddings from
   * `embedModel` and retrieval adds a vector list to FTS. Absent = off (the
   * default) until the model is pulled; with the model missing or slow,
   * retrieval silently stays FTS-only. VYOM_EMBEDDINGS=on|off.
   */
  readonly embeddings?: true;
  /** The embedder model tag (VYOM_EMBED_MODEL). */
  readonly embedModel: string;
  /**
   * The file knowledge index (spec §4.3): the folders the owner chose for
   * notes, PDFs and documents to be indexed in idle time and searched with
   * `search_my_files`. Absent = off (the default). VYOM_KNOWLEDGE_FOLDERS, a
   * JSON array of up to 8 absolute folders (`~/` allowed). Vectors join only
   * when `embeddings` is on too; otherwise word search only.
   */
  readonly knowledgeFolders?: readonly string[];
  /** The local image engine (spec §9.1, phase 3): `mflux` (VYOM_IMAGE_ENGINE=mflux, model VYOM_IMAGE_MODEL); absent = no make_image tool. */
  readonly imageEngine?: { readonly kind: 'mflux'; readonly model: string };
}

export interface CloudHelperConfig {
  readonly service: 'coarena';
  readonly baseUrl: string;
  /** The chosen model first, then the others to try when one is at capacity. */
  readonly models: readonly string[];
  /** The key, read on use. A function so it never shows up when the config is printed or serialised. */
  readonly apiKey: () => string;
}

export const COARENA_BASE_URL = 'https://coarena.ai/api/v1';
/** Coarena's free models in fallback order (ergo → deepseek → gemini). */
export const COARENA_FREE_MODELS: readonly string[] = ['ergo-1-0', 'deepseek-v4-1-flash-1017', 'gemini-3-8-flash'];

type Environment = Readonly<Record<string, string | undefined>>;

function boundedInteger(
  env: Environment,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }

  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return value;
}

function localOllamaBaseUrl(raw: string | undefined): string {
  const value = raw === undefined ? 'http://127.0.0.1:11434' : raw.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('VYOM_OLLAMA_BASE_URL must be a valid local HTTP URL.');
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '::1'].includes(hostname) ||
    url.username !== '' ||
    url.password !== '' ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    throw new Error('VYOM_OLLAMA_BASE_URL must use HTTP on localhost or a loopback address, without credentials or query parameters.');
  }

  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

export function validateOllamaModel(value: string): string {
  const model = value.trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(model) || model.includes('://')) {
    throw new Error('VYOM_OLLAMA_MODEL must be a non-empty model name of at most 128 valid characters.');
  }
  return model;
}

export const DEFAULT_OLLAMA_MODEL = 'qwen3:14b';

export const DEFAULT_TALKER_MODEL = 'qwen3:4b-instruct-2507-q4_K_M';
/** The embedder (spec §9.1): Qwen3-Embedding 0.6B, about 0.8 GB, loaded on demand. `ollama pull qwen3-embedding:0.6b`. */
export const DEFAULT_EMBED_MODEL = 'qwen3-embedding:0.6b';

/** The Deep-work model: a Modelfile with a pinned context (scripts/modelfiles/vyom-deep.Modelfile). */
export const DEFAULT_DEEP_MODEL = 'vyom-deep';

/** VYOM_MODE: normal (default) or deep. */
function modeSetting(raw: string | undefined): { mode?: 'deep' } {
  const value = raw?.trim().toLowerCase() ?? '';
  if (value === '' || value === 'normal') return {};
  if (value === 'deep') return { mode: 'deep' };
  throw new Error("VYOM_MODE must be 'normal' or 'deep'.");
}

/** VYOM_MEMORY_AUTOWRITE: off (default), on, or judge. */
function memoryAutoWriteSetting(raw: string | undefined): { memoryAutoWrite?: 'rules' | 'judge' } {
  const value = raw?.trim().toLowerCase() ?? '';
  if (['', '0', 'false', 'no', 'off'].includes(value)) return {};
  if (['1', 'true', 'yes', 'on', 'rules'].includes(value)) return { memoryAutoWrite: 'rules' };
  if (value === 'judge') return { memoryAutoWrite: 'judge' };
  throw new Error("VYOM_MEMORY_AUTOWRITE must be 'on', 'judge' or 'off'.");
}

/** VYOM_TALKER_MODEL: a model name, or "off". Default: the 4B talker. */
function talkerSetting(raw: string | undefined, usesOllama: boolean): { talkerModel?: string } {
  if (!usesOllama || raw?.trim().toLowerCase() === 'off') return {};
  return { talkerModel: validateOllamaModel(raw === undefined || raw.trim() === '' ? DEFAULT_TALKER_MODEL : raw.trim()) };
}

function modelName(raw: string | undefined): string {
  return validateOllamaModel(raw === undefined ? DEFAULT_OLLAMA_MODEL : raw);
}

function searxngUrl(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error('VYOM_SEARXNG_URL must be a valid http(s) URL.');
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username !== '' || url.password !== '') {
    throw new Error('VYOM_SEARXNG_URL must be an http(s) URL without credentials.');
  }
  return url.href;
}

function booleanSetting(env: Environment, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  throw new Error(`${name} must be true or false.`);
}

function allowedRoots(raw: string | undefined): readonly string[] {
  // Default: the whole machine for the current user. Protected system and
  // credential paths stay blocked by the filesystem layer. An explicit JSON
  // array narrows access (and `[]` disables filesystem tools entirely).
  if (raw === undefined || raw.trim() === '') return ['/'];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('VYOM_ALLOWED_ROOTS must be a JSON array of absolute directory paths.');
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length > 32 ||
    parsed.some(root =>
      typeof root !== 'string' ||
      root.trim() === '' ||
      root !== root.trim() ||
      root.includes('\0') ||
      !isAbsolute(root))
  ) {
    throw new Error('VYOM_ALLOWED_ROOTS must be a JSON array of at most 32 absolute directory paths.');
  }
  return parsed;
}

/** VYOM_KNOWLEDGE_FOLDERS: a JSON array of up to 8 absolute folders (`~/` expands to home); empty or unset = off. */
function knowledgeFoldersSetting(raw: string | undefined): { knowledgeFolders?: readonly string[] } {
  if (raw === undefined || raw.trim() === '') return {};
  const invalid = 'VYOM_KNOWLEDGE_FOLDERS must be a JSON array of at most 8 absolute folder paths, e.g. ["~/Documents/Notes"].';
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(invalid);
  }
  if (!Array.isArray(parsed) || parsed.length > 8 || parsed.some(item => typeof item !== 'string')) throw new Error(invalid);
  const folders = (parsed as string[]).map(item => (item.startsWith('~/') ? join(homedir(), item.slice(2)) : item));
  if (folders.some(folder => folder.trim() !== folder || folder === '' || folder.includes('\0') || folder.length > 4_096 || !isAbsolute(folder))) {
    throw new Error(invalid);
  }
  return folders.length === 0 ? {} : { knowledgeFolders: [...new Set(folders)] };
}

function dataDirectory(raw: string | undefined): string {
  const value = raw ?? join(homedir(), 'Library', 'Application Support', 'Vyomara');
  if (value.trim() !== value || value.includes('\0') || !isAbsolute(value)) {
    throw new Error('VYOM_DATA_DIR must be an absolute local directory path.');
  }
  return value;
}

/**
 * The Coarena helper settings when COARENA_API_KEY is present, whatever
 * VYOM_CLOUD_HELPER says: the desktop's owner switch decides whether they are
 * used. VYOM_CLOUD_MODEL picks the first model (default ergo-1-0);
 * VYOM_CLOUD_BASE_URL overrides the service URL (https, or http on loopback
 * for tests). Undefined when there is no key.
 */
export function coarenaHelper(env: Environment): CloudHelperConfig | undefined {
  const key = env.COARENA_API_KEY?.trim();
  if (key === undefined || key === '') return undefined;
  if (!/^[\x21-\x7e]{8,512}$/u.test(key)) throw new Error('COARENA_API_KEY has an unexpected format.');
  const chosen = env.VYOM_CLOUD_MODEL?.trim() || COARENA_FREE_MODELS[0]!;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/u.test(chosen)) throw new Error('VYOM_CLOUD_MODEL must be a model name.');
  let baseUrl: string;
  try {
    baseUrl = cloudBaseUrl(env.VYOM_CLOUD_BASE_URL?.trim() || COARENA_BASE_URL);
  } catch {
    throw new Error('VYOM_CLOUD_BASE_URL must be https (or http on loopback), without credentials or query parameters.');
  }
  return {
    service: 'coarena',
    baseUrl,
    models: [chosen, ...COARENA_FREE_MODELS.filter(model => model !== chosen)],
    apiKey: () => key,
  };
}

/**
 * VYOM_CLOUD_HELPER=coarena turns the cloud helper on (default off); it also
 * needs COARENA_API_KEY. Used by the CLI; the desktop uses the owner switch
 * (`withCloudHelper`).
 */
function cloudHelperSetting(env: Environment): { cloudHelper?: CloudHelperConfig } {
  const service = env.VYOM_CLOUD_HELPER?.trim().toLowerCase();
  if (service === undefined || service === '' || service === 'off') return {};
  if (service !== 'coarena') throw new Error("VYOM_CLOUD_HELPER must be 'coarena' or 'off'.");
  const helper = coarenaHelper(env);
  return helper ? { cloudHelper: helper } : {};
}

/**
 * The desktop's per-request override (ADR-0035): the owner's switch decides.
 * On with a helper (key present) -> the cloud helper is set; otherwise it is
 * removed, so no cloud call can happen, whatever the environment said.
 */
export function withCloudHelper(config: AppConfig, enabled: boolean, helper: CloudHelperConfig | undefined): AppConfig {
  if (enabled && helper) return { ...config, cloudHelper: helper };
  const { cloudHelper, ...rest } = config;
  void cloudHelper;
  return rest;
}

export function loadConfig(env: Environment): AppConfig {
  const providerValue = env.VYOM_PROVIDER?.trim() || 'ollama';
  if (providerValue !== 'ollama' && providerValue !== 'placeholder') {
    throw new Error("VYOM_PROVIDER must be 'ollama' or 'placeholder'.");
  }
  const usesOllama = providerValue === 'ollama';

  return {
    provider: providerValue,
    ollamaBaseUrl: usesOllama
      ? localOllamaBaseUrl(env.VYOM_OLLAMA_BASE_URL)
      : 'http://127.0.0.1:11434',
    ollamaModel: usesOllama ? modelName(env.VYOM_OLLAMA_MODEL) : DEFAULT_OLLAMA_MODEL,
    ollamaNumCtx: boundedInteger(env, 'VYOM_OLLAMA_NUM_CTX', 32_768, 2_048, 262_144),
    ollamaThink: booleanSetting(env, 'VYOM_OLLAMA_THINK', false),
    ...talkerSetting(env.VYOM_TALKER_MODEL, usesOllama),
    ...modeSetting(env.VYOM_MODE),
    deepModel: validateOllamaModel(env.VYOM_DEEP_MODEL?.trim() || DEFAULT_DEEP_MODEL),
    searxngUrl: searxngUrl(env.VYOM_SEARXNG_URL),
    filesystemAllowedRoots: allowedRoots(env.VYOM_ALLOWED_ROOTS),
    dataDirectory: dataDirectory(env.VYOM_DATA_DIR),
    maxAgentIterations: boundedInteger(env, 'VYOM_MAX_AGENT_ITERATIONS', 40, 1, 200),
    maxToolCalls: boundedInteger(env, 'VYOM_MAX_TOOL_CALLS', 80, 0, 400),
    taskWallSeconds: boundedInteger(env, 'VYOM_TASK_WALL_SECONDS', 600, 30, 86_400),
    requestTimeoutMs: boundedInteger(env, 'VYOM_REQUEST_TIMEOUT_MS', 300_000, 1_000, 1_800_000),
    toolTimeoutMs: boundedInteger(env, 'VYOM_TOOL_TIMEOUT_MS', 30_000, 50, 300_000),
    commandTimeoutMs: boundedInteger(env, 'VYOM_COMMAND_TIMEOUT_MS', 120_000, 1_000, 1_800_000),
    maxInputChars: boundedInteger(env, 'VYOM_MAX_INPUT_CHARS', 32_000, 1, 200_000),
    maxToolOutputChars: boundedInteger(env, 'VYOM_MAX_TOOL_OUTPUT_CHARS', 24_000, 1, 200_000),
    maxToolInputChars: boundedInteger(env, 'VYOM_MAX_TOOL_INPUT_CHARS', 400_000, 1, 2_000_000),
    maxResponseChars: boundedInteger(env, 'VYOM_MAX_RESPONSE_CHARS', 32_000, 1_000, 200_000),
    maxFileBytes: boundedInteger(env, 'VYOM_MAX_FILE_BYTES', 2_097_152, 1, 16_777_216),
    maxDirectoryEntries: boundedInteger(env, 'VYOM_MAX_DIRECTORY_ENTRIES', 300, 1, 2_000),
    maxTreeDepth: boundedInteger(env, 'VYOM_MAX_TREE_DEPTH', 4, 1, 12),
    ...cloudHelperSetting(env),
    ...memoryAutoWriteSetting(env.VYOM_MEMORY_AUTOWRITE),
    ...(booleanSetting(env, 'VYOM_NIGHTLY_MODEL', false) ? { nightlyModel: true as const } : {}),
    ...(booleanSetting(env, 'VYOM_EMBEDDINGS', false) ? { embeddings: true as const } : {}),
    embedModel: validateOllamaModel(env.VYOM_EMBED_MODEL?.trim() || DEFAULT_EMBED_MODEL),
    ...knowledgeFoldersSetting(env.VYOM_KNOWLEDGE_FOLDERS),
    ...(env.VYOM_IMAGE_ENGINE?.trim() === 'mflux' ? { imageEngine: { kind: 'mflux' as const, model: /^[a-z0-9-]{1,30}$/u.test(env.VYOM_IMAGE_MODEL?.trim() ?? '') ? env.VYOM_IMAGE_MODEL!.trim() : 'schnell' } } : {}),
  };
}
