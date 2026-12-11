/** search_text: content search with a regular expression or plain text. */
import { type Dirent, constants as fsConstants } from 'node:fs';
import { open } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { AppConfig } from '../../config/config.ts';
import { canonicalRoots, compareText, resolveAllowedPath } from './paths.ts';
import { checkCancelled, type DirectoryHandle, FilesystemToolError, globToRegExp, isProtectedFilesystemPath, type SafeFilesystemPath, SKIPPED_DIRECTORY_NAMES } from './shared.ts';

// ---------------------------------------------------------------------------
// Content search (search_text)
// ---------------------------------------------------------------------------

export interface TextSearchInput {
  readonly pattern: string;
  readonly path: string;
  readonly glob?: string;
  readonly ignore_case?: boolean;
  readonly max_results?: number;
}

interface TextSearchMatch {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

export interface TextSearchOutput {
  readonly matches: readonly TextSearchMatch[];
  readonly filesScanned: number;
  readonly truncated: boolean;
  /** Set when nothing matched: how to search more widely. */
  readonly hint?: string;
}

const TEXT_SEARCH_MAX_FILE_BYTES = 1_048_576;
const TEXT_SEARCH_MAX_FILES = 25_000;

function searchExpression(pattern: string, ignoreCase: boolean): RegExp {
  const flags = ignoreCase ? 'iu' : 'u';
  try {
    return new RegExp(pattern, flags);
  } catch {
    // Not a valid regular expression: search for the literal text instead.
    return new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
  }
}

export async function searchText(
  input: TextSearchInput,
  config: AppConfig,
  signal: AbortSignal,
  openDirectory: (path: string) => Promise<DirectoryHandle>,
): Promise<TextSearchOutput> {
  const roots = await canonicalRoots(config.filesystemAllowedRoots, signal);
  const protectedExtra = [config.dataDirectory];
  let start: SafeFilesystemPath;
  try {
    start = await resolveAllowedPath(input.path, roots, 'directory', signal, protectedExtra);
  } catch (error) {
    if (!(error instanceof FilesystemToolError) || error.code !== 'invalid-path') throw error;
    start = await resolveAllowedPath(input.path, roots, 'file', signal, protectedExtra);
  }
  const expression = searchExpression(input.pattern, input.ignore_case ?? false);
  const fileFilter = input.glob ? globToRegExp(input.glob) : undefined;
  const limit = input.max_results ?? 100;
  const matches: TextSearchMatch[] = [];
  let filesScanned = 0;
  let truncated = false;
  let outputChars = 64;

  const scanFile = async (path: string): Promise<boolean> => {
    let file;
    try {
      file = await open(path, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
      const stats = await file.stat();
      if (!stats.isFile() || stats.size > TEXT_SEARCH_MAX_FILE_BYTES) return true;
      const buffer = Buffer.alloc(stats.size);
      let length = 0;
      while (length < buffer.length) {
        const result = await file.read(buffer, length, buffer.length - length, length);
        if (result.bytesRead === 0) break;
        length += result.bytesRead;
      }
      const bytes = buffer.subarray(0, length);
      if (bytes.subarray(0, 8192).includes(0)) return true;
      filesScanned += 1;
      const lines = bytes.toString('utf8').split(/\r?\n/u);
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index] ?? '';
        expression.lastIndex = 0;
        if (!expression.test(line)) continue;
        const text = line.length > 240 ? `${line.slice(0, 240)}…` : line;
        const match = { path, line: index + 1, text };
        outputChars += JSON.stringify(match).length + 1;
        if (matches.length >= limit || outputChars > config.maxToolOutputChars - 256) {
          truncated = true;
          return false;
        }
        matches.push(match);
      }
      return true;
    } catch {
      return true;
    } finally {
      await file?.close().catch(() => undefined);
    }
  };

  if (start.stats.isFile()) {
    await scanFile(start.target);
    return { matches, filesScanned, truncated };
  }

  const pending: string[] = [start.target];
  while (pending.length > 0) {
    checkCancelled(signal);
    const directoryPath = pending.shift();
    if (directoryPath === undefined) break;
    const children: Dirent[] = [];
    let directory;
    try {
      directory = await openDirectory(directoryPath);
      while (true) {
        const entry = await directory.read();
        if (!entry) break;
        children.push(entry);
      }
    } catch {
      truncated = true;
      continue;
    } finally {
      await directory?.close().catch(() => undefined);
    }
    children.sort((left, right) => compareText(left.name, right.name));
    for (const child of children) {
      checkCancelled(signal);
      const childPath = resolve(directoryPath, child.name);
      if (isProtectedFilesystemPath(childPath, roots, protectedExtra)) continue;
      if (child.isDirectory()) {
        if (!SKIPPED_DIRECTORY_NAMES.has(child.name)) pending.push(childPath);
        continue;
      }
      if (!child.isFile()) continue;
      if (fileFilter && !fileFilter.test(child.name)) continue;
      if (filesScanned >= TEXT_SEARCH_MAX_FILES) {
        return { matches, filesScanned, truncated: true };
      }
      if (!await scanFile(childPath)) return { matches, filesScanned, truncated: true };
    }
  }
  return withSearchHint({ matches, filesScanned, truncated }, input);
}

/** With no matches, say how to widen the search, so the model does not conclude the code is absent. */
function withSearchHint(output: TextSearchOutput, input: TextSearchInput): TextSearchOutput {
  if (output.matches.length > 0) return output;
  const tips = [
    ...(input.glob ? [`the glob "${input.glob}" may exclude the right files: retry without glob`] : []),
    ...(input.ignore_case ? [] : ['retry with ignore_case: true']),
    'search a shorter or simpler pattern (part of the name)',
  ];
  return { ...output, hint: `No matches in ${output.filesScanned} files. Before concluding it does not exist: ${tips.join('; ')}.` };
}
