/** list_directory. */
import type { AppConfig } from '../../config/config.ts';
import { canonicalRoots, entryType, outputFits, resolveAllowedPath, retainLexicallyFirst } from './paths.ts';
import { checkCancelled, closeDirectoryOnAbort, type DirectoryHandle, type ListedEntry, type ListInput, type ListOutput, publicFilesystemError } from './shared.ts';

export async function hasDirectoryEntries(
  path: string,
  signal: AbortSignal,
  openDirectory: (path: string) => Promise<DirectoryHandle>,
): Promise<boolean> {
  let directory;
  let removeAbortListener: (() => void) | undefined;
  try {
    directory = await openDirectory(path);
    removeAbortListener = closeDirectoryOnAbort(directory, signal);
    checkCancelled(signal);
    return (await directory.read()) !== null;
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
}

export async function listDirectory(
  input: ListInput,
  config: AppConfig,
  signal: AbortSignal,
  openDirectory: (path: string) => Promise<DirectoryHandle>,
): Promise<ListOutput> {
  const roots = await canonicalRoots(config.filesystemAllowedRoots, signal);
  const target = await resolveAllowedPath(input.path, roots, 'directory', signal, [config.dataDirectory]);
  const limit = input.maxEntries ?? config.maxDirectoryEntries;
  const entries: ListedEntry[] = [];
  let truncated = false;
  let directory;
  let removeAbortListener: (() => void) | undefined;
  try {
    directory = await openDirectory(target.target);
    removeAbortListener = closeDirectoryOnAbort(directory, signal);
    while (true) {
      checkCancelled(signal);
      const entry = await directory.read();
      if (!entry) break;
      const candidate = { name: entry.name, type: entryType(entry) } satisfies ListedEntry;
      if (!retainLexicallyFirst(entries, candidate, limit)) {
        truncated = true;
      }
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
  while (entries.length > 0 && !outputFits({ entries, truncated: true }, config.maxToolOutputChars)) {
    entries.pop();
    truncated = true;
  }
  return { entries, truncated };
}
