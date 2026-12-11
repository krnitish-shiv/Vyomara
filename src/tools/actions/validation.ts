/** Input checks for the action tools: commands, apps, URLs and browser steps. */
import { isAbsolute } from 'node:path';
import { APP_CONTROL_ACTIONS, type AppControlAction, type BrowserAction } from './ports.ts';
import { isPrivateHost } from '../web/index.ts';

export interface BrowserInput {
  readonly action: BrowserAction['kind'];
  readonly query?: string;
  readonly url?: string;
  readonly link?: number;
  readonly direction?: 'down' | 'up';
  readonly offset?: number;
  readonly field?: number;
  readonly text?: string;
  readonly submit?: boolean;
  readonly tab?: number;
}

const BROWSER_ACTIONS = ['search', 'open', 'read', 'click', 'scroll', 'back', 'type', 'find', 'tabs', 'switch', 'close'];
const BROWSER_KEYS = ['action', 'query', 'url', 'link', 'direction', 'offset', 'field', 'text', 'submit', 'tab'];

export function browserInputError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  if (typeof value.action !== 'string' || !BROWSER_ACTIONS.includes(value.action)) return `action must be one of: ${BROWSER_ACTIONS.join(', ')}.`;
  if (Object.keys(value).some(key => !BROWSER_KEYS.includes(key))) return `Use only ${BROWSER_KEYS.join(', ')}.`;
  if (value.action === 'search' && (typeof value.query !== 'string' || value.query.trim() === '' || value.query.length > 400)) return 'search needs query (the search words).';
  if (value.action === 'type') {
    if (!Number.isInteger(value.field) || (value.field as number) < 1 || (value.field as number) > 200) return 'type needs field: an input number from the last read.';
    if (typeof value.text !== 'string' || value.text.length > 2_000) return 'type needs text (at most 2000 characters).';
    if (value.submit !== undefined && typeof value.submit !== 'boolean') return 'submit must be true or false.';
  }
  if (value.action === 'find' && (typeof value.text !== 'string' || value.text.trim() === '' || value.text.length > 200)) return 'find needs text (the words to look for on the page).';
  if (value.action === 'switch' && (!Number.isInteger(value.tab) || (value.tab as number) < 1 || (value.tab as number) > 200)) return 'switch needs tab: a tab number from tabs.';
  if (value.action === 'open') {
    if (typeof value.url !== 'string') return 'open needs url.';
    try {
      const url = new URL(value.url);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'url must be http(s).';
      if (isPrivateHost(url.hostname)) return 'Local or private network addresses are not allowed.';
    } catch {
      return 'url must be a full http(s) address.';
    }
  }
  if (value.action === 'click' && (!Number.isInteger(value.link) || (value.link as number) < 1 || (value.link as number) > 200)) return 'click needs link: a link number from the last read.';
  if (value.action === 'scroll' && value.direction !== undefined && value.direction !== 'down' && value.direction !== 'up') return 'direction must be "down" or "up".';
  if (value.offset !== undefined && (!Number.isInteger(value.offset) || (value.offset as number) < 0)) return 'offset must be a non-negative integer.';
  return undefined;
}


export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function onlyKeys(value: Record<string, unknown>, keys: readonly string[]): string | undefined {
  const unknown = Object.keys(value).filter(key => !keys.includes(key));
  return unknown.length > 0 ? `Unknown argument(s): ${unknown.join(', ')}. Use only: ${keys.join(', ')}.` : undefined;
}

/** Small models send `null` or `""` for options they mean to omit; treat both as omitted. */
export function dropNulls(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, candidate]) => candidate !== null && candidate !== ''));
}

/** Application names as shown in /Applications, e.g. "Visual Studio Code", "Google Chrome". */
export const APPLICATION_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._&+'()-]{0,79}$/u;

const APPLICATION_ALIASES: Readonly<Record<string, string>> = {
  'vs code': 'Visual Studio Code',
  vscode: 'Visual Studio Code',
  code: 'Visual Studio Code',
  'visual studio code': 'Visual Studio Code',
  chrome: 'Google Chrome',
  'google chrome': 'Google Chrome',
  google: 'Google Chrome',
  safari: 'Safari',
  terminal: 'Terminal',
  finder: 'Finder',
  notes: 'Notes',
  calendar: 'Calendar',
  calculator: 'Calculator',
  calc: 'Calculator',
  settings: 'System Settings',
  'system settings': 'System Settings',
  'system preferences': 'System Settings',
  mail: 'Mail',
  music: 'Music',
  slack: 'Slack',
  iterm: 'iTerm',
  iterm2: 'iTerm',
  firefox: 'Firefox',
  cursor: 'Cursor',
};

export function normalizeApplicationName(value: string): string {
  const trimmed = value.trim().replace(/\.app$/iu, '');
  return APPLICATION_ALIASES[trimmed.toLocaleLowerCase()] ?? trimmed;
}

export function validateWebUrl(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'url must be a complete web address such as https://www.google.com/search?q=…';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Only http and https web addresses can be opened.';
  if (url.username !== '' || url.password !== '') return 'Web addresses with embedded credentials are not allowed.';
  return undefined;
}

export interface CommandInput {
  readonly command: string;
  readonly cwd: string;
  readonly timeout_seconds?: number;
  readonly background?: boolean;
}

export interface CommandOutput {
  readonly status: 'completed' | 'rejected';
  readonly command: string;
  readonly cwd: string;
  /** How the run was approved: by the user now, or by an earlier "always allow". */
  readonly approval?: 'user' | 'remembered';
  readonly exitCode?: number | null;
  readonly timedOut?: boolean;
  readonly output?: string;
  readonly truncated?: boolean;
  readonly durationMs?: number;
}

export interface ApplicationInput {
  readonly application: string;
  readonly path?: string;
  readonly line?: number;
}

export interface ApplicationOutput {
  readonly status: 'opened' | 'rejected';
  readonly application: string;
  readonly path?: string;
  readonly approval?: 'user' | 'remembered';
}

export interface UrlInput {
  readonly url: string;
  readonly browser?: string;
}

export interface UrlOutput {
  readonly status: 'opened' | 'rejected';
  readonly url: string;
  readonly browser?: string;
  readonly approval?: 'user' | 'remembered';
}

export function commandError(value: unknown, maxTimeoutSeconds: number): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  const keys = onlyKeys(value, ['command', 'cwd', 'timeout_seconds', 'background']);
  if (keys) return keys;
  if (value.background !== undefined && typeof value.background !== 'boolean') return 'background must be true or false.';
  if (typeof value.command !== 'string' || value.command.trim() === '') return 'command must be a non-empty shell command.';
  if (value.command.length > 8_000 || value.command.includes('\0')) return 'command is too long or contains invalid characters.';
  if (typeof value.cwd !== 'string' || !isAbsolute(value.cwd)) return 'cwd must be the absolute directory to run the command in (usually the project root).';
  if (value.timeout_seconds !== undefined && (
    typeof value.timeout_seconds !== 'number' ||
    !Number.isSafeInteger(value.timeout_seconds) ||
    value.timeout_seconds < 1 ||
    value.timeout_seconds > maxTimeoutSeconds
  )) return `timeout_seconds must be an integer between 1 and ${maxTimeoutSeconds}.`;
  return undefined;
}

export function applicationError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  const keys = onlyKeys(value, ['application', 'path', 'line']);
  if (keys) return keys;
  if (typeof value.application !== 'string' || !APPLICATION_NAME.test(normalizeApplicationName(value.application))) {
    return 'application must be a macOS application name such as "Visual Studio Code" or "Google Chrome".';
  }
  if (value.path !== undefined && (typeof value.path !== 'string' || !isAbsolute(value.path) || value.path.split('/').includes('..'))) {
    return 'path must be an absolute file or folder path to open in the application.';
  }
  if (value.line !== undefined && (typeof value.line !== 'number' || !Number.isSafeInteger(value.line) || value.line < 1)) {
    return 'line must be a positive line number.';
  }
  if (value.line !== undefined && value.path === undefined) return 'line needs a file path.';
  return undefined;
}

export function controlError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  const keys = onlyKeys(value, ['application', 'action']);
  if (keys) return keys;
  if (typeof value.application !== 'string' || !APPLICATION_NAME.test(normalizeApplicationName(value.application))) {
    return 'application must be a macOS application name such as "Visual Studio Code".';
  }
  if (typeof value.action !== 'string' || !APP_CONTROL_ACTIONS.includes(value.action as AppControlAction)) {
    return `action must be one of: ${APP_CONTROL_ACTIONS.join(', ')}.`;
  }
  return undefined;
}

export function urlError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  const keys = onlyKeys(value, ['url', 'browser']);
  if (keys) return keys;
  if (typeof value.url !== 'string' || value.url.length > 4_096) return 'url must be a web address.';
  const invalid = validateWebUrl(value.url);
  if (invalid) return invalid;
  if (value.browser !== undefined && (typeof value.browser !== 'string' || !APPLICATION_NAME.test(normalizeApplicationName(value.browser)))) {
    return 'browser must be an application name such as "Google Chrome" or "Safari".';
  }
  return undefined;
}
