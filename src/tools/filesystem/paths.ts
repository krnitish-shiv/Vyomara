/** Resolving a requested path to a real path inside the allowed roots, never through a symlink escape. */
import type { Stats } from 'node:fs';
import { lstat, realpath, stat } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import type { AppConfig } from '../../config/config.ts';
import { type CanonicalRoot, checkCancelled, type EntryType, FilesystemToolError, isProtectedFilesystemPath, isWithin, publicFilesystemError, type SafeFilesystemPath, validPath } from './shared.ts';

export async function canonicalRoots(roots: readonly string[], signal: AbortSignal): Promise<CanonicalRoot[]> {
  if (roots.length === 0) {
    throw new FilesystemToolError(
      'Filesystem access is unavailable because no allowed roots are configured.',
      'permission-denied',
    );
  }
  const result: CanonicalRoot[] = [];
  for (const configuredRoot of roots) {
    checkCancelled(signal);
    try {
      const root = await realpath(configuredRoot);
      if (!(await stat(root)).isDirectory()) {
        throw new FilesystemToolError('A configured filesystem root is not a directory.', 'invalid-path');
      }
      result.push({ configured: configuredRoot, canonical: root });
    } catch (error) {
      throw publicFilesystemError(error);
    }
  }
  return result.filter((item, index) =>
    result.findIndex(other => other.canonical === item.canonical) === index);
}

export async function resolveAllowedPath(
  inputPath: string,
  roots: readonly CanonicalRoot[],
  kind: 'file' | 'directory',
  signal: AbortSignal,
  additionalProtectedPaths: readonly string[] = [],
): Promise<SafeFilesystemPath> {
  if (!validPath(inputPath)) {
    throw new FilesystemToolError(
      'The filesystem path is invalid; use an absolute path without parent traversal.',
      'invalid-path',
    );
  }
  const normalized = resolve(inputPath);
  if (isProtectedFilesystemPath(normalized, roots, additionalProtectedPaths)) {
    throw new FilesystemToolError('Protected system and credential paths are not accessible.', 'permission-denied');
  }
  const matchingRoots = roots
    .filter(root => isWithin(root.configured, normalized) || isWithin(root.canonical, normalized))
    .sort((left, right) => {
      const leftLength = Math.max(
        isWithin(left.configured, normalized) ? left.configured.length : 0,
        isWithin(left.canonical, normalized) ? left.canonical.length : 0,
      );
      const rightLength = Math.max(
        isWithin(right.configured, normalized) ? right.configured.length : 0,
        isWithin(right.canonical, normalized) ? right.canonical.length : 0,
      );
      return rightLength - leftLength;
    });
  const matchedRoot = matchingRoots[0];
  if (!matchedRoot) {
    throw new FilesystemToolError('The requested path is outside the allowed filesystem roots.', 'outside-root');
  }

  const lexicalRoot = isWithin(matchedRoot.configured, normalized)
    ? matchedRoot.configured
    : matchedRoot.canonical;
  const suffix = relative(lexicalRoot, normalized);
  const root = matchedRoot.canonical;
  let expectedTarget = resolve(root, suffix);
  let actualTarget: string;
  try {
    actualTarget = await realpath(normalized);
  } catch (error) {
    throw publicFilesystemError(error);
  }
  if (!isWithin(root, actualTarget)) {
    throw new FilesystemToolError('Symbolic links are not allowed in requested paths.', 'invalid-path');
  }
  if (isProtectedFilesystemPath(actualTarget, roots, additionalProtectedPaths)) {
    throw new FilesystemToolError('Protected system and credential paths are not accessible.', 'permission-denied');
  }
  if (actualTarget !== expectedTarget) {
    // macOS volumes ignore case: "~/projects/app" is "~/Projects/app", not a link. Use the real spelling.
    if (!sameIgnoringCase(actualTarget, expectedTarget)) {
      throw new FilesystemToolError('Symbolic links are not allowed in requested paths.', 'invalid-path');
    }
    expectedTarget = actualTarget;
  }

  const segments = relative(root, expectedTarget).split(sep).filter(Boolean);
  let current = root;
  let currentStats: Stats;
  try {
    currentStats = await lstat(root);
    if (currentStats.isSymbolicLink() || !currentStats.isDirectory()) {
      throw new FilesystemToolError('Configured filesystem root is not a safe directory.', 'invalid-path');
    }
    for (const segment of segments) {
      checkCancelled(signal);
      current = resolve(current, segment);
      currentStats = await lstat(current);
      if (currentStats.isSymbolicLink()) {
        throw new FilesystemToolError('Symbolic links are not allowed in requested paths.', 'invalid-path');
      }
    }
    const canonicalTarget = await realpath(current);
    if (!isWithin(root, canonicalTarget)) {
      throw new FilesystemToolError('The requested path is outside the allowed filesystem roots.', 'outside-root');
    }
    if (canonicalTarget !== expectedTarget) {
      throw new FilesystemToolError('Symbolic links are not allowed in requested paths.', 'invalid-path');
    }
  } catch (error) {
    throw publicFilesystemError(error);
  }

  if (kind === 'file' && !currentStats.isFile()) {
    throw new FilesystemToolError('The requested path is not a regular file.', 'invalid-path');
  }
  if (kind === 'directory' && !currentStats.isDirectory()) {
    throw new FilesystemToolError('The requested path is not a directory.', 'invalid-path');
  }
  return { root, target: current, stats: currentStats };
}

function sameIgnoringCase(a: string, b: string): boolean {
  return process.platform === 'darwin' && a.toLowerCase() === b.toLowerCase();
}

export async function resolveSafeFilesystemPath(
  inputPath: string,
  config: AppConfig,
  kind: 'file' | 'directory',
  signal: AbortSignal,
): Promise<SafeFilesystemPath> {
  return resolveAllowedPath(
    inputPath,
    await canonicalRoots(config.filesystemAllowedRoots, signal),
    kind,
    signal,
    [config.dataDirectory],
  );
}

export function entryType(entry: { isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }): EntryType {
  if (entry.isSymbolicLink()) return 'symlink';
  if (entry.isDirectory()) return 'directory';
  if (entry.isFile()) return 'file';
  return 'other';
}

export function outputFits(value: unknown, maximum: number): boolean {
  return JSON.stringify(value).length <= maximum;
}

export function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function retainLexicallyFirst<T extends { readonly name: string }>(
  entries: T[],
  candidate: T,
  maximum: number,
): boolean {
  if (maximum < 1) return false;
  const position = entries.findIndex(entry => compareText(entry.name, candidate.name) > 0);
  entries.splice(position < 0 ? entries.length : position, 0, candidate);
  if (entries.length > maximum) {
    entries.pop();
    return false;
  }
  return true;
}
