/** directory_tree: a bounded breadth-first project tree. */
import type { Dirent } from 'node:fs';
import { resolve } from 'node:path';
import type { AppConfig } from '../../config/config.ts';
import { hasDirectoryEntries } from './list.ts';
import { canonicalRoots, compareText, entryType, outputFits, resolveAllowedPath, retainLexicallyFirst } from './paths.ts';
import { checkCancelled, closeDirectoryOnAbort, type DirectoryHandle, FilesystemToolError, isProtectedFilesystemPath, publicFilesystemError, type ResolvedPath, SKIPPED_DIRECTORY_NAMES, type TreeEntry, type TreeInput, type TreeOutput } from './shared.ts';

export async function directoryTree(
  input: TreeInput,
  config: AppConfig,
  signal: AbortSignal,
  openDirectory: (path: string) => Promise<DirectoryHandle>,
): Promise<TreeOutput> {
  const roots = await canonicalRoots(config.filesystemAllowedRoots, signal);
  const target = await resolveAllowedPath(input.path, roots, 'directory', signal, [config.dataDirectory]);
  const maxDepth = input.maxDepth ?? config.maxTreeDepth;
  const maxEntries = input.maxEntries ?? config.maxDirectoryEntries;
  const entries: TreeEntry[] = [];
  let truncated = false;
  let stopTraversal = false;

  const visit = async (directoryPath: string, relativeParent: string, depth: number): Promise<void> => {
    if (depth > maxDepth || stopTraversal) return;
    checkCancelled(signal);
    let directory;
    const children: Dirent[] = [];
    let omittedChildren = false;
    let removeAbortListener: (() => void) | undefined;
    try {
      directory = await openDirectory(directoryPath);
      removeAbortListener = closeDirectoryOnAbort(directory, signal);
      while (true) {
        checkCancelled(signal);
        const entry = await directory.read();
        if (!entry) break;
        const remaining = maxEntries - entries.length;
        if (remaining <= 0) {
          omittedChildren = true;
          break;
        }
        // Scan the whole directory while retaining only the lexically first
        // candidates that can fit in the remaining global entry budget.
        if (!retainLexicallyFirst(children, entry, remaining)) omittedChildren = true;
      }
    } catch (error) {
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

    for (const child of children) {
      if (stopTraversal) break;
      if (entries.length >= maxEntries) {
        truncated = true;
        stopTraversal = true;
        break;
      }
      const entryPath = relativeParent ? `${relativeParent}/${child.name}` : child.name;
      const type = entryType(child);
      if (isProtectedFilesystemPath(resolve(directoryPath, child.name), roots, [config.dataDirectory])) {
        truncated = true;
        continue;
      }
      const candidate: TreeEntry = { name: child.name, path: entryPath, type, depth };
      if (!outputFits({ entries: [...entries, candidate], truncated: true }, config.maxToolOutputChars)) {
        truncated = true;
        stopTraversal = true;
        break;
      }
      entries.push(candidate);
      if (type !== 'directory') continue;
      if (SKIPPED_DIRECTORY_NAMES.has(child.name)) {
        entries[entries.length - 1] = { ...candidate, collapsed: true };
        continue;
      }

      let safeChild: ResolvedPath | undefined;
      try {
        safeChild = await resolveAllowedPath(
          resolve(directoryPath, child.name),
          roots,
          'directory',
          signal,
          [config.dataDirectory],
        );
      } catch (error) {
        if (
          error instanceof FilesystemToolError &&
          error.message === 'Symbolic links are not allowed in requested paths.'
        ) {
          const index = entries.findIndex(item => item.path === entryPath);
          if (index >= 0) entries[index] = { ...candidate, type: 'symlink' };
        } else {
          throw error;
        }
      }
      if (!safeChild) continue;
      if (depth < maxDepth) {
        await visit(safeChild.target, entryPath, depth + 1);
      } else if (await hasDirectoryEntries(safeChild.target, signal, openDirectory)) {
        truncated = true;
      }
    }

    if (omittedChildren) {
      truncated = true;
      stopTraversal = true;
    }
  };

  try {
    await visit(target.target, '', 1);
  } catch (error) {
    throw publicFilesystemError(error);
  }
  entries.sort((left, right) => compareText(left.path, right.path));
  return { entries, truncated };
}
