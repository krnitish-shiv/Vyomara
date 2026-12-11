/** Action proposals, approval decisions, standing grants and the approval memory. */
import type { AppControlAction } from './ports.ts';
import { APPLICATION_NAME } from './validation.ts';

/** An action that changes something outside Vyomara and therefore needs the user's approval. */
export type ActionProposal =
  | {
    readonly kind: 'command';
    readonly command: string;
    readonly cwd: string;
    readonly timeoutSeconds: number;
  }
  | { readonly kind: 'application'; readonly application: string; readonly target?: string; readonly line?: number }
  | { readonly kind: 'url'; readonly url: string; readonly application?: string }
  | { readonly kind: 'app-control'; readonly application: string; readonly action: AppControlAction }
  | {
    /** Vyomara itself requests a page or a search; the host receives the URL or query. */
    readonly kind: 'web';
    readonly operation: 'fetch' | 'search';
    readonly target: string;
    readonly host: string;
  }
  | {
    /** A tool on an MCP server the user configured; arguments as JSON text. */
    readonly kind: 'mcp';
    readonly server: string;
    readonly tool: string;
    readonly arguments: string;
  }
  | {
    /** The Mac itself (volume, dark mode, lock, clipboard, keystrokes, …); `detail` says exactly what happens. */
    readonly kind: 'system';
    readonly action: string;
    readonly detail: string;
  }
  | {
    /**
     * Save a skill the owner taught (ADR-0040), shown in full. Never
     * remembered and never approved by full control: it is text that later
     * returns to the model, so the owner reads every word once.
     */
    readonly kind: 'skill';
    /** Desk id or twin id, and how people say it ("Kavach desk", "Vyomara"). */
    readonly owner: string;
    readonly ownerLabel: string;
    readonly name: string;
    readonly when: string;
    readonly steps: readonly string[];
    /** A taught skill with this name already exists and is replaced. */
    readonly replaces: boolean;
  };

/**
 * The user's answer: `false` rejects, `true` approves once, and `'always'`
 * approves and remembers this exact command in this folder for the rest of the
 * app session (commands and web hosts only).
 */
export type ApprovalDecision = boolean | 'always';

export interface ActionApprovalPort {
  /** Resolve truthy only when the user explicitly approves this exact action. */
  request(action: ActionProposal, signal: AbortSignal): Promise<ApprovalDecision>;
}

/** A permission the user granted once, kept across restarts until revoked. */
export type StandingGrant =
  | { readonly kind: 'app'; readonly application: string }
  | { readonly kind: 'browser'; readonly browser: string }
  | { readonly kind: 'host'; readonly host: string }
  /** Run commands matching `pattern` (exact, or a prefix ending in *) in `folder` and its subfolders. */
  | { readonly kind: 'command'; readonly folder: string; readonly pattern: string };

/** Shell syntax that chains or redirects commands: never covered by a * pattern. */
const CHAINING = /[;&|`<>\n\\]|\$\(/u;

/** "pnpm test*" matches "pnpm test" and "pnpm test --watch", but never "pnpm test && rm -rf ~". */
export function commandMatches(pattern: string, command: string): boolean {
  const trimmed = command.trim();
  if (!pattern.endsWith('*')) return trimmed === pattern.trim();
  const prefix = pattern.slice(0, -1).trimEnd();
  return prefix !== '' && trimmed.startsWith(prefix) && !CHAINING.test(trimmed) && (trimmed.length === prefix.length || trimmed[prefix.length] === ' ' || prefix.endsWith(' '));
}

function folderContains(folder: string, cwd: string): boolean {
  const base = folder.replace(/\/+$/u, '');
  return cwd === base || cwd.startsWith(`${base}/`);
}

/** The default browser in browser grants. */
export const DEFAULT_BROWSER = 'default browser';

export function grantId(grant: StandingGrant): string {
  switch (grant.kind) {
    case 'app': return `app:${grant.application}`;
    case 'browser': return `browser:${grant.browser}`;
    case 'command': return `command:${grant.folder}\t${grant.pattern.trim()}`;
    default: return `host:${grant.host.toLowerCase()}`;
  }
}

export function parseGrantId(id: string): StandingGrant | undefined {
  const separator = id.indexOf(':');
  const kind = id.slice(0, separator);
  const value = id.slice(separator + 1).trim();
  if (separator < 1 || value === '' || value.length > (kind === 'command' ? 4_400 : 253)) return undefined;
  if (kind === 'app' && APPLICATION_NAME.test(value)) return { kind: 'app', application: value };
  if (kind === 'browser' && (value === DEFAULT_BROWSER || APPLICATION_NAME.test(value))) return { kind: 'browser', browser: value };
  if (kind === 'host' && /^[a-z0-9.-]+$/u.test(value)) return { kind: 'host', host: value };
  if (kind === 'command') {
    const tab = value.indexOf('\t');
    const folder = value.slice(0, tab);
    const pattern = value.slice(tab + 1).trim();
    if (tab > 0 && folder.startsWith('/') && !/[\n\t]/u.test(folder) && pattern !== '' && pattern.length <= 300 && !/[\n\t]/u.test(pattern) && pattern !== '*') {
      return { kind: 'command', folder, pattern };
    }
  }
  return undefined;
}

export interface ApprovalMemoryOptions {
  /** Grant IDs saved earlier (e.g. "app:Visual Studio Code"). */
  readonly grants?: readonly string[];
  /** Called with all grant IDs whenever they change, so the host can save them. */
  readonly onGrantsChanged?: (grants: readonly string[]) => void;
}

/**
 * What the user chose to "always allow":
 * - standing grants (open an app, open pages in a browser, read a web host),
 *   kept across restarts by the host until revoked;
 * - exact commands in exact folders, kept in memory only until the app quits.
 */
export class ApprovalMemory {
  readonly #commands = new Set<string>();
  readonly #grants = new Set<string>();
  readonly #onGrantsChanged: ((grants: readonly string[]) => void) | undefined;

  constructor(options: ApprovalMemoryOptions = {}) {
    for (const id of options.grants ?? []) {
      const grant = parseGrantId(id);
      if (grant) this.#grants.add(grantId(grant));
    }
    this.#onGrantsChanged = options.onGrantsChanged;
  }

  static key(command: string, cwd: string): string {
    return `${cwd}\n${command.trim()}`;
  }

  has(command: string, cwd: string): boolean {
    if (this.#commands.has(ApprovalMemory.key(command, cwd))) return true;
    for (const id of this.#grants) {
      const grant = parseGrantId(id);
      if (grant?.kind === 'command' && folderContains(grant.folder, cwd) && commandMatches(grant.pattern, command)) return true;
    }
    return false;
  }

  /** "Always allow here": this exact command in this folder, kept across restarts until revoked. */
  allow(command: string, cwd: string): void {
    this.#commands.add(ApprovalMemory.key(command, cwd));
    this.grant({ kind: 'command', folder: cwd, pattern: command.trim().replace(/\*$/u, '') });
  }

  hasGrant(grant: StandingGrant): boolean {
    return this.#grants.has(grantId(grant));
  }

  grant(grant: StandingGrant): void {
    const id = grantId(grant);
    if (this.#grants.has(id)) return;
    this.#grants.add(id);
    this.#onGrantsChanged?.(this.grants());
  }

  revoke(id: string): boolean {
    const removed = this.#grants.delete(id);
    if (removed) this.#onGrantsChanged?.(this.grants());
    return removed;
  }

  grants(): string[] {
    return [...this.#grants].sort();
  }

  hasHost(host: string): boolean {
    return this.hasGrant({ kind: 'host', host });
  }

  allowHost(host: string): void {
    this.grant({ kind: 'host', host });
  }

  /** Forget session-only command approvals (standing grants stay). */
  clearCommands(): void {
    this.#commands.clear();
  }

  get size(): number {
    return this.#commands.size + this.#grants.size;
  }
}
