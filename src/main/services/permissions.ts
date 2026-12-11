/**
 * The owner's standing permissions (apps, browsers, web hosts, commands) and
 * the full-control switch (ADR-0032), kept in `permissions.json`.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { ApprovalMemory, DEFAULT_BROWSER, parseGrantId } from '../../tools/actions/index.ts';

export interface PermissionsView {
  readonly grants: readonly { readonly id: string; readonly kind: string; readonly label: string }[];
  readonly fullControl: boolean;
}

export function describeGrant(id: string): { readonly id: string; readonly kind: string; readonly label: string } | undefined {
  const grant = parseGrantId(id);
  if (!grant) return undefined;
  const label = grant.kind === 'app'
    ? `Open ${grant.application}`
    : grant.kind === 'browser'
      ? `Open web pages in ${grant.browser === DEFAULT_BROWSER ? 'your default browser' : grant.browser}`
      : grant.kind === 'command'
        ? `Run \`${grant.pattern}\` in ${grant.folder.replace(homedir(), '~')}`
        : `Read pages from ${grant.host}`;
  return { id, kind: grant.kind, label };
}

export class PermissionsService {
  /**
   * Full control (the owner's choice): the twins act without asking for each
   * step; only deletions, dangerous commands, and Shortcuts runs still ask (full-control.ts).
   * On unless the owner turns it off in Permissions.
   */
  fullControl = true;
  /** Standing permissions, loaded from disk at startup. */
  memory = new ApprovalMemory();
  readonly #path: string;

  constructor(path: string) {
    this.#path = path;
  }

  async load(): Promise<void> {
    this.memory = new ApprovalMemory({
      grants: await this.#readGrants(),
      onGrantsChanged: grants => {
        void this.#write(grants).catch(() => {
          console.error(JSON.stringify({ event: 'permissions.save-failed' }));
        });
      },
    });
  }

  async setFullControl(enabled: boolean): Promise<void> {
    this.fullControl = enabled;
    await this.#write(this.memory.grants());
  }

  view(): PermissionsView {
    return {
      grants: this.memory.grants().flatMap(id => describeGrant(id) ?? []),
      fullControl: this.fullControl,
    };
  }

  async #readGrants(): Promise<readonly string[]> {
    try {
      const value: unknown = JSON.parse(await readFile(this.#path, 'utf8'));
      if (typeof value !== 'object' || value === null) return [];
      if (typeof (value as { fullControl?: unknown }).fullControl === 'boolean') this.fullControl = (value as { fullControl: boolean }).fullControl;
      if (!Array.isArray((value as { grants?: unknown }).grants)) return [];
      return (value as { grants: unknown[] }).grants.filter((grant): grant is string => typeof grant === 'string');
    } catch {
      return [];
    }
  }

  async #write(grants: readonly string[]): Promise<void> {
    await mkdir(dirname(this.#path), { recursive: true, mode: 0o700 });
    const temporaryPath = `${this.#path}.tmp`;
    await writeFile(temporaryPath, JSON.stringify({ grants, fullControl: this.fullControl }, null, 2), { encoding: 'utf8', mode: 0o600 });
    await rename(temporaryPath, this.#path);
  }
}
