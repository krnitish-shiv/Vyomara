/** Shared types, the tool error, input checks, protected paths and cancellation helpers. */
import type { Dir, Dirent, Stats } from 'node:fs';
import type { FileHandle } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, resolve, sep } from 'node:path';
import type { FileOperationKind } from '../../desktop/contracts.ts';
import { ToolFailure, type ToolFailureCode } from '../contracts.ts';

export type EntryType = 'file' | 'directory' | 'symlink' | 'other';

export interface PathInput {
  readonly path: string;
}

export interface ListInput extends PathInput {
  readonly maxEntries?: number;
}

export interface TreeInput extends PathInput {
  readonly maxDepth?: number;
  readonly maxEntries?: number;
}

export interface SearchInput {
  readonly query: string;
  readonly path?: string;
  readonly maxEntries?: number;
}

export interface SearchOutput {
  readonly matches: readonly { readonly path: string; readonly type: 'file' | 'directory' }[];
  readonly scannedDirectories: number;
  readonly skippedDirectories: number;
  readonly truncated: boolean;
}

export interface OperationOutput {
  readonly status: 'applied' | 'rejected';
  readonly operation: FileOperationKind;
  readonly path: string;
}

export interface ListedEntry {
  readonly name: string;
  readonly type: EntryType;
}

export interface ListOutput {
  readonly entries: readonly ListedEntry[];
  readonly truncated: boolean;
}

export interface TreeEntry extends ListedEntry {
  readonly path: string;
  readonly depth: number;
  /** Set for dependency/build folders (node_modules, .git, …) that are listed but not expanded. */
  readonly collapsed?: true;
}

/**
 * Generated, dependency, and VCS folders. They are listed but never expanded
 * by the tree or traversed by searches, so results stay focused on source.
 */
export const SKIPPED_DIRECTORY_NAMES: ReadonlySet<string> = new Set([
  '.git', '.hg', '.svn', 'node_modules', 'bower_components', '.pnpm-store',
  'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache',
  '.parcel-cache', 'coverage', '.nyc_output', 'target', '.gradle', '.idea',
  '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.venv',
  'venv', 'Pods', 'DerivedData', '.build', '.terraform', 'vendor',
]);

export interface TreeOutput {
  readonly entries: readonly TreeEntry[];
  readonly truncated: boolean;
}

export interface ReadOutput {
  readonly content: string;
  readonly bytes: number;
}

export interface ResolvedPath {
  readonly root: string;
  readonly target: string;
  readonly stats: Stats;
}

export interface CanonicalRoot {
  readonly configured: string;
  readonly canonical: string;
}

export interface SafeFilesystemPath {
  readonly root: string;
  readonly target: string;
  readonly stats: Stats;
}

export interface DirectoryHandle {
  read(): Promise<Dirent | null>;
  close(): Promise<void>;
}

export interface ReadFileHandle {
  stat(): Promise<Stats>;
  read(buffer: Buffer, offset: number, length: number, position: number): Promise<{ bytesRead: number; buffer: Buffer }>;
  close(): Promise<void>;
}

export interface FilesystemToolOperations {
  readonly openDirectory?: (path: string) => Promise<DirectoryHandle>;
  readonly openFile?: (path: string, flags: number) => Promise<ReadFileHandle>;
}

export class FilesystemToolError extends ToolFailure {
  constructor(message: string, code: ToolFailureCode = 'tool-failed') {
    super(message, code);
    this.name = 'FilesystemToolError';
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

export function validUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const current = value.charCodeAt(index);
    if (current >= 0xD800 && current <= 0xDBFF) {
      if (index + 1 >= value.length) return false;
      const following = value.charCodeAt(index + 1);
      if (following < 0xDC00 || following > 0xDFFF) return false;
      index += 1;
    } else if (current >= 0xDC00 && current <= 0xDFFF) {
      return false;
    }
  }
  return true;
}

export function validPath(value: unknown): value is string {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 4096 &&
    !value.includes('\0') &&
    validUnicode(value) &&
    isAbsolute(value) &&
    !value.split(sep).includes('..');
}

export function isWithin(root: string, target: string): boolean {
  const normalizedRoot = resolve(root);
  const normalizedTarget = resolve(target);
  return normalizedRoot === sep ||
    normalizedTarget === normalizedRoot ||
    normalizedTarget.startsWith(`${normalizedRoot}${sep}`);
}

function joinHome(...parts: string[]): string {
  return resolve(homedir(), ...parts);
}

const DEFAULT_PROTECTED_PATHS = [
  '/System',
  '/Library',
  '/Applications',
  '/usr',
  '/bin',
  '/sbin',
  '/etc',
  '/var',
  '/private/etc',
  '/private/var',
  '/dev',
  '/proc',
  '/sys',
  '/boot',
  '/root',
  joinHome('Library', 'Keychains'),
  joinHome('Library', 'Application Support', 'Vyomara'),
  joinHome('.ssh'),
  joinHome('.gnupg'),
  joinHome('.aws'),
  joinHome('.azure'),
  joinHome('.kube'),
  joinHome('.config', 'gcloud'),
  joinHome('.config', 'gh'),
  joinHome('.docker'),
  joinHome('.local', 'share', 'keyrings'),
  joinHome('.netrc'),
  joinHome('.npmrc'),
  joinHome('.git-credentials'),
].map(path => resolve(path));

export function isProtectedFilesystemPath(
  path: string,
  roots: readonly CanonicalRoot[],
  additionalProtectedPaths: readonly string[] = [],
): boolean {
  if (!roots.some(root => root.canonical === sep)) return false;
  const normalized = resolve(path);
  return DEFAULT_PROTECTED_PATHS.some(protectedPath => isWithin(protectedPath, normalized)) ||
    additionalProtectedPaths.some(protectedPath => isWithin(resolve(protectedPath), normalized));
}

/** Convert a simple filename glob (`*`, `?`) to an anchored, case-insensitive RegExp. */
export function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('*', '.*')
    .replaceAll('?', '.');
  return new RegExp(`^${escaped}$`, 'iu');
}

export function checkCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new FilesystemToolError('Filesystem operation was cancelled.');
}

export function closeDirectoryOnAbort(directory: Pick<Dir, 'close'>, signal: AbortSignal): () => void {
  const close = () => {
    void directory.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  return () => signal.removeEventListener('abort', close);
}

export function closeFileOnAbort(file: Pick<FileHandle, 'close'>, signal: AbortSignal): () => void {
  const close = () => {
    void file.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  return () => signal.removeEventListener('abort', close);
}

export function publicFilesystemError(error: unknown): FilesystemToolError {
  if (error instanceof FilesystemToolError) return error;
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? error.code
    : undefined;
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return new FilesystemToolError('The requested file or directory was not found. Do not guess paths: use find_files with its name to locate it. To find a function, class, or variable, use search_text with its name; it is usually not a file name.', 'not-found');
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return new FilesystemToolError('The filesystem path is not accessible.', 'permission-denied');
  }
  if (code === 'ELOOP') {
    return new FilesystemToolError('Symbolic links are not allowed in requested paths.', 'invalid-path');
  }
  return new FilesystemToolError('The filesystem operation failed safely.', 'tool-failed');
}
