/** find_files: name and glob search under the allowed roots. */
import type { Dirent } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { AppConfig } from '../../config/config.ts';
import { canonicalRoots, compareText, entryType, outputFits, resolveAllowedPath, retainLexicallyFirst } from './paths.ts';
import { checkCancelled, closeDirectoryOnAbort, type DirectoryHandle, FilesystemToolError, globToRegExp, isProtectedFilesystemPath, publicFilesystemError, type SearchInput, type SearchOutput, SKIPPED_DIRECTORY_NAMES } from './shared.ts';

export async function searchFilesystem(
  input: SearchInput,
  config: AppConfig,
  signal: AbortSignal,
  openDirectory: (path: string) => Promise<DirectoryHandle>,
): Promise<SearchOutput> {
  const roots = await canonicalRoots(config.filesystemAllowedRoots, signal);
  const targetPath = input.path ?? roots[0]?.configured;
  if (!targetPath) {
    throw new FilesystemToolError('Filesystem access is unavailable because no allowed roots are configured.', 'permission-denied');
  }
  const target = await resolveAllowedPath(targetPath, roots, 'directory', signal, [config.dataDirectory]);
  const query = input.query.toLocaleLowerCase();
  const globPattern = /[*?]/.test(query) ? globToRegExp(query) : undefined;
  const nameMatches = (name: string): boolean => {
    const lower = name.toLocaleLowerCase();
    return globPattern ? globPattern.test(lower) : lower.includes(query);
  };
  const limit = input.maxEntries ?? config.maxDirectoryEntries;
  const directoryLimit = 10_000;
  const depthLimit = 32;
  const prioritizeHome = input.path === undefined && roots.some(root => root.canonical === sep);
  const home = resolve(homedir());
  const projectRootNames = new Set([
    'code',
    'codes',
    'developer',
    'development',
    'dev',
    'documents',
    'desktop',
    'downloads',
    'projects',
    'repos',
    'repositories',
    'source',
    'src',
    'work',
    'workspace',
    'workspaces',
  ]);
  const projectPending: { path: string; depth: number }[] = [];
  const homePending: { path: string; depth: number }[] = [];
  const otherPending: { path: string; depth: number }[] = [];
  let projectIndex = 0;
  let homeIndex = 0;
  let otherIndex = 0;
  const enqueue = (directory: { path: string; depth: number }): void => {
    const path = resolve(directory.path);
    const relativeToHome = relative(home, path);
    const isInsideHome = relativeToHome === '' ||
      (!isAbsolute(relativeToHome) &&
        relativeToHome !== '..' &&
        !relativeToHome.startsWith(`..${sep}`));
    const firstHomeSegment = relativeToHome.split(sep)[0]?.toLocaleLowerCase();
    const prioritizedProjectPath = isInsideHome && (
      relativeToHome === '' ||
      (firstHomeSegment !== undefined && projectRootNames.has(firstHomeSegment))
    );
    const isAncestorOfHome = path === sep || home.startsWith(`${path}${sep}`);
    if (prioritizeHome && (prioritizedProjectPath || isAncestorOfHome)) {
      projectPending.push(directory);
    } else if (prioritizeHome && isInsideHome) {
      homePending.push(directory);
    } else {
      otherPending.push(directory);
    }
  };
  enqueue({ path: target.target, depth: 0 });
  const matches: SearchOutput['matches'][number][] = [];
  let scannedDirectories = 0;
  let skippedDirectories = 0;
  let truncated = false;
  let exactNameMatchFound = false;

  while (
    projectIndex < projectPending.length ||
    homeIndex < homePending.length ||
    otherIndex < otherPending.length
  ) {
    checkCancelled(signal);
    if (scannedDirectories >= directoryLimit || matches.length >= limit) {
      truncated = true;
      break;
    }
    const current = projectIndex < projectPending.length
      ? projectPending[projectIndex++]
      : homeIndex < homePending.length
        ? homePending[homeIndex++]
        : otherPending[otherIndex++];
    if (!current) break;
    let directory;
    let removeAbortListener: (() => void) | undefined;
    const children: Dirent[] = [];
    try {
      directory = await openDirectory(current.path);
      removeAbortListener = closeDirectoryOnAbort(directory, signal);
      scannedDirectories += 1;
      while (true) {
        checkCancelled(signal);
        const entry = await directory.read();
        if (!entry) break;
        if (!retainLexicallyFirst(children, entry, 1_000)) truncated = true;
      }
    } catch (error) {
      if (
        scannedDirectories > 0 &&
        error instanceof Error &&
        typeof error === 'object' &&
        'code' in error &&
        (error.code === 'EACCES' || error.code === 'EPERM' || error.code === 'ENOENT' || error.code === 'ENOTDIR')
      ) {
        skippedDirectories += 1;
        truncated = true;
        continue;
      }
      throw publicFilesystemError(error);
    } finally {
      removeAbortListener?.();
      if (directory) {
        try {
          await directory.close();
        } catch {
          // The iterator may already have closed the directory handle.
        }
      }
    }

    const childDirectories: string[] = [];
    for (const child of children) {
      checkCancelled(signal);
      const childPath = resolve(current.path, child.name);
      const type = entryType(child);
      if (isProtectedFilesystemPath(childPath, roots, [config.dataDirectory])) {
        if (type === 'directory') skippedDirectories += 1;
        truncated = true;
        continue;
      }
      if ((type === 'file' || type === 'directory') && nameMatches(child.name)) {
        matches.push({ path: childPath, type });
        if (!globPattern && child.name.toLocaleLowerCase() === query) {
          exactNameMatchFound = true;
          break;
        }
        if (matches.length >= limit) {
          truncated = true;
          break;
        }
      }
      if (type !== 'directory') continue;
      if (SKIPPED_DIRECTORY_NAMES.has(child.name) || child.name === '.Trash') continue;
      if (current.depth >= depthLimit) {
        truncated = true;
        continue;
      }
      try {
        const safeChild = await resolveAllowedPath(
          childPath,
          roots,
          'directory',
          signal,
          [config.dataDirectory],
        );
        childDirectories.push(safeChild.target);
      } catch (error) {
        if (
          error instanceof FilesystemToolError &&
          ['invalid-path', 'permission-denied', 'not-found'].includes(error.code)
        ) {
          skippedDirectories += 1;
          truncated = true;
          continue;
        }
        throw error;
      }
    }
    if (exactNameMatchFound) {
      truncated = true;
      break;
    }
    for (const childPath of childDirectories) {
      enqueue({ path: childPath, depth: current.depth + 1 });
    }
  }

  matches.sort((left, right) => compareText(left.path, right.path));
  while (
    matches.length > 0 &&
    !outputFits(
      { matches, scannedDirectories, skippedDirectories, truncated: true },
      config.maxToolOutputChars,
    )
  ) {
    matches.pop();
    truncated = true;
  }
  return { matches, scannedDirectories, skippedDirectories, truncated };
}
