/**
 * The file knowledge index (spec §4.3 "aapki files, PDFs, notes ka index"):
 * text from files in the folders the owner chose, chunked into the
 * `FileIndexStore`, found again by words (FTS5) and, when embeddings are on,
 * by meaning (vectors fused by RRF).
 *
 * Safety: only the owner's chosen folders are read, each one checked against
 * the allowed filesystem roots and the protected paths, and never `/`,
 * `/Users`, `/Volumes` or the whole home folder. Symlinks are never followed,
 * hidden and dependency folders are skipped, and every run is bounded (files
 * looked at, files read, bytes and chunks per file, chunks in total). Lines
 * that look like a password or key are dropped before anything is stored.
 */
import { constants, type Dirent } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import type { DocumentKind, DocumentTextReader } from '../../connectors/mac/document-text.ts';
import type { FileChunk, FileIndexStore } from '../../storage/file-index.ts';
import { looksSecret } from '../../storage/memory-store.ts';
import { canonicalRoots, isWithin, resolveAllowedPath, SKIPPED_DIRECTORY_NAMES } from '../../tools/filesystem/index.ts';
import { rrf } from '../memory/retrieve.ts';
import { chunkText } from './chunk.ts';

export interface FileIndexLimits {
  /** Folders the owner may choose. */
  readonly maxFolders: number;
  /** Files kept in the index (the walk stops collecting after this many). */
  readonly maxFiles: number;
  /** Directory entries looked at in one run. */
  readonly maxWalkEntries: number;
  readonly maxDepth: number;
  /** Changed files read in one run; the rest wait for the next run. */
  readonly maxFilesPerRun: number;
  readonly maxTextFileBytes: number;
  readonly maxDocumentBytes: number;
  /** Text kept from one file before chunking. */
  readonly maxTextChars: number;
  readonly maxChunksPerFile: number;
  /** Chunks in the whole index (keeps brute-force vector search fast). */
  readonly maxTotalChunks: number;
}

export const FILE_INDEX_LIMITS: FileIndexLimits = {
  maxFolders: 8,
  maxFiles: 2_000,
  maxWalkEntries: 20_000,
  maxDepth: 10,
  maxFilesPerRun: 60,
  maxTextFileBytes: 1_048_576,
  maxDocumentBytes: 32 * 1_048_576,
  maxTextChars: 60_000,
  maxChunksPerFile: 60,
  maxTotalChunks: 20_000,
};

/** Plain-text files read directly (notes, data, source). */
export const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.md', '.markdown', '.txt', '.text', '.rst', '.org', '.tex', '.csv', '.tsv', '.json', '.yaml', '.yml', '.toml',
  '.html', '.htm', '.xml', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.kt',
  '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.rb', '.php', '.sh', '.sql', '.css', '.scss', '.lua', '.r',
]);

/** Documents whose text comes from the Mac (PDFKit, textutil). */
export const DOCUMENT_EXTENSIONS: ReadonlyMap<string, DocumentKind> = new Map([
  ['.pdf', 'pdf'], ['.docx', 'word'], ['.doc', 'word'], ['.rtf', 'word'], ['.odt', 'word'],
]);

/** Mac packages and libraries: folders on disk, but not the owner's documents. */
const PACKAGE_SUFFIXES = ['.app', '.photoslibrary', '.musiclibrary', '.tvlibrary', '.bundle', '.framework', '.xcassets', '.rtfd', '.pages', '.numbers', '.key'];

export type FileKind = 'text' | DocumentKind;

/** What kind of file this is for the index, or undefined when it is not indexed. */
export function fileKindOf(name: string): FileKind | undefined {
  const extension = extname(name).toLowerCase();
  if (TEXT_EXTENSIONS.has(extension)) return 'text';
  return DOCUMENT_EXTENSIONS.get(extension);
}

/** Hidden entries, dependency and build folders, and Mac packages are never walked. */
export function skippedDirectory(name: string): boolean {
  const lower = name.toLowerCase();
  return name.startsWith('.') || SKIPPED_DIRECTORY_NAMES.has(name) || PACKAGE_SUFFIXES.some(suffix => lower.endsWith(suffix));
}

export interface RefusedFolder {
  readonly path: string;
  readonly reason: string;
}

export interface FolderCheck {
  /** Real paths of the usable folders, nested ones folded into their parent. */
  readonly folders: readonly string[];
  readonly refused: readonly RefusedFolder[];
}

async function tooBroad(): Promise<ReadonlySet<string>> {
  const home = await realpath(homedir()).catch(() => resolve(homedir()));
  return new Set(['/', '/Users', '/Volumes', '/private', home]);
}

/**
 * The folders that may be indexed: each chosen folder must be a real
 * directory inside the allowed filesystem roots, not protected, not reached
 * through a symlink, and narrower than the whole disk or home folder.
 */
export async function approvedFolders(
  chosen: readonly string[],
  allowedRoots: readonly string[],
  dataDirectory: string,
  signal: AbortSignal,
  limits: FileIndexLimits = FILE_INDEX_LIMITS,
): Promise<FolderCheck> {
  if (chosen.length === 0) return { folders: [], refused: [] };
  if (allowedRoots.length === 0) return { folders: [], refused: chosen.map(path => ({ path, reason: 'filesystem access is off' })) };
  const roots = await canonicalRoots(allowedRoots, signal);
  const broad = await tooBroad();
  const folders: string[] = [];
  const refused: RefusedFolder[] = [];
  for (const path of chosen.slice(0, limits.maxFolders)) {
    try {
      const safe = await resolveAllowedPath(path, roots, 'directory', signal, [dataDirectory]);
      if (broad.has(safe.target)) refused.push({ path, reason: 'too broad; choose a folder such as ~/Documents/Notes' });
      else folders.push(safe.target);
    } catch (error) {
      refused.push({ path, reason: error instanceof Error ? error.message : 'not usable' });
    }
  }
  for (const path of chosen.slice(limits.maxFolders)) refused.push({ path, reason: `at most ${limits.maxFolders} folders` });
  const unique = [...new Set(folders)];
  return { folders: unique.filter(folder => !unique.some(other => other !== folder && isWithin(other, folder))), refused };
}

interface Candidate {
  readonly path: string;
  readonly kind: FileKind;
  readonly size: number;
  readonly mtimeMs: number;
}

interface Walk {
  readonly files: readonly Candidate[];
  /** False when a cap stopped the walk: files not seen may still exist. */
  readonly complete: boolean;
}

function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) throw Object.assign(new Error('The file index run was cancelled.'), { code: 'cancelled' });
}

/** Breadth-first walk of the approved folders, never through a symlink, within the caps. */
async function walk(folders: readonly string[], limits: FileIndexLimits, signal: AbortSignal): Promise<Walk> {
  const files: Candidate[] = [];
  let looked = 0;
  let complete = true;
  const queue: { path: string; depth: number }[] = folders.map(path => ({ path, depth: 0 }));
  while (queue.length > 0) {
    checkAbort(signal);
    const { path: directory, depth } = queue.shift()!;
    let entries: Dirent[];
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      looked += 1;
      if (looked > limits.maxWalkEntries || files.length >= limits.maxFiles) return { files, complete: false };
      // Dirent types come from lstat: a symlink is never a file or directory here, so it is never followed.
      if (entry.isSymbolicLink()) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (skippedDirectory(entry.name)) continue;
        if (depth + 1 > limits.maxDepth) complete = false;
        else queue.push({ path, depth: depth + 1 });
        continue;
      }
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const kind = fileKindOf(entry.name);
      if (!kind) continue;
      try {
        const stats = await lstat(path);
        if (stats.isFile()) files.push({ path, kind, size: stats.size, mtimeMs: stats.mtimeMs });
      } catch {
        // Vanished between readdir and lstat.
      }
    }
  }
  return { files, complete };
}

/** Reads a text file without following a symlink; undefined when it looks binary. */
async function readTextFile(path: string, maxBytes: number, maxChars: number): Promise<string | undefined> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) return undefined;
    const length = Math.min(stats.size, maxBytes);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    const bytes = buffer.subarray(0, bytesRead);
    if (bytes.subarray(0, 8_192).includes(0)) return undefined;
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).slice(0, maxChars);
  } finally {
    await handle.close();
  }
}

/** Drops lines that look like a password, key, OTP or card number: the index never stores them. */
export function withoutSecretLines(text: string): string {
  return text.split('\n').filter(line => !looksSecret(line)).join('\n');
}

export interface FileIndexOptions {
  /** The folders the owner chose (config `knowledgeFolders`). */
  readonly chosenFolders: readonly string[];
  readonly allowedRoots: readonly string[];
  readonly dataDirectory: string;
  readonly store: FileIndexStore;
  readonly readDocument: DocumentTextReader;
  readonly signal: AbortSignal;
  readonly limits?: FileIndexLimits;
}

export interface FileIndexRun {
  readonly folders: number;
  readonly refused: readonly RefusedFolder[];
  readonly indexed: number;
  readonly skipped: number;
  readonly removed: number;
  /** Changed files left for the next run (per-run or total caps). */
  readonly pending: number;
  /** False when a cap stopped the walk. */
  readonly complete: boolean;
}

async function textOf(candidate: Candidate, options: FileIndexOptions, limits: FileIndexLimits): Promise<string | undefined> {
  if (candidate.kind === 'text') {
    if (candidate.size > limits.maxTextFileBytes) return undefined;
    return readTextFile(candidate.path, limits.maxTextFileBytes, limits.maxTextChars);
  }
  if (candidate.size > limits.maxDocumentBytes) return undefined;
  return options.readDocument(candidate.path, candidate.kind, limits.maxTextChars, options.signal);
}

/** Still a regular file at its own real path, inside an approved folder (guards against a swap after the walk). */
async function stillInside(path: string, folders: readonly string[]): Promise<boolean> {
  try {
    const real = await realpath(path);
    return real === path && folders.some(folder => isWithin(folder, real)) && (await lstat(real)).isFile();
  } catch {
    return false;
  }
}

/** Files of the index that must go: outside the approved folders now, or gone from disk. */
async function staleFiles(store: FileIndexStore, folders: readonly string[], walked: Walk): Promise<string[]> {
  const seen = new Set(walked.files.map(file => file.path));
  const stale: string[] = [];
  for (const path of store.files().keys()) {
    if (!folders.some(folder => isWithin(folder, path))) stale.push(path);
    else if (!seen.has(path)) {
      if (walked.complete) stale.push(path);
      else if (!(await lstat(path).then(stats => stats.isFile(), () => false))) stale.push(path);
    }
  }
  return stale;
}

/** One bounded index run: drop stale files, then read and chunk up to `maxFilesPerRun` new or changed ones. */
export async function indexFileFolders(options: FileIndexOptions): Promise<FileIndexRun> {
  const limits = options.limits ?? FILE_INDEX_LIMITS;
  const { store, signal } = options;
  const check = await approvedFolders(options.chosenFolders, options.allowedRoots, options.dataDirectory, signal, limits);
  const walked = check.folders.length === 0 ? { files: [], complete: true } : await walk(check.folders, limits, signal);
  const stale = await staleFiles(store, check.folders, walked);
  store.remove(stale);
  const known = store.files();
  const changed = walked.files.filter(file => {
    const before = known.get(file.path);
    return before === undefined || before.size !== file.size || before.mtimeMs !== file.mtimeMs;
  });
  let totalChunks = store.stats().chunks;
  let indexed = 0;
  let skipped = 0;
  let done = 0;
  for (const candidate of changed.slice(0, limits.maxFilesPerRun)) {
    checkAbort(signal);
    const previous = known.get(candidate.path)?.chunks ?? 0;
    if (totalChunks - previous >= limits.maxTotalChunks) break;
    done += 1;
    const file = { path: candidate.path, size: candidate.size, mtimeMs: candidate.mtimeMs };
    let text: string | undefined;
    if (await stillInside(candidate.path, check.folders)) {
      try {
        text = await textOf(candidate, options, limits);
      } catch {
        checkAbort(signal);
        text = undefined;
      }
    }
    if (text === undefined) {
      store.replace({ ...file, status: 'skipped' }, [], false);
      totalChunks -= previous;
      skipped += 1;
      continue;
    }
    const room = Math.min(limits.maxChunksPerFile, limits.maxTotalChunks - (totalChunks - previous));
    const { chunks, truncated } = chunkText(withoutSecretLines(text), { maxChunks: room });
    store.replace({ ...file, status: chunks.length > 0 ? 'ok' : 'empty' }, chunks, truncated);
    totalChunks += chunks.length - previous;
    indexed += 1;
  }
  return {
    folders: check.folders.length,
    refused: check.refused,
    indexed,
    skipped,
    removed: stale.length,
    pending: changed.length - done,
    complete: walked.complete,
  };
}

export interface FileSearchHit {
  readonly path: string;
  /** 1-based chunk number within the file. */
  readonly part: number;
  readonly text: string;
}

/** Top hits taken from each ranked list before fusion. */
const SEARCH_LIST_SIZE = 10;

/**
 * The best `limit` chunks for `query`: FTS hits and, when given, the vector
 * hits (chunk ids nearest by embedding), fused by RRF. Only chunks of files
 * inside `folders` (the currently approved ones) are returned.
 */
export function searchFileChunks(
  store: Pick<FileIndexStore, 'search' | 'chunks'>,
  query: string,
  limit: number,
  folders: readonly string[],
  vectorHits: readonly number[] = [],
): readonly FileSearchHit[] {
  const inside = (chunk: FileChunk): boolean => folders.some(folder => isWithin(folder, chunk.path));
  const fts = store.search(query, SEARCH_LIST_SIZE).filter(inside);
  const byId = new Map(fts.map(chunk => [String(chunk.id), chunk]));
  const vectorIds = vectorHits.slice(0, SEARCH_LIST_SIZE);
  for (const chunk of store.chunks(vectorIds.filter(id => !byId.has(String(id))))) {
    if (inside(chunk)) byId.set(String(chunk.id), chunk);
  }
  const scores = rrf([fts.map(chunk => String(chunk.id)), vectorIds.map(String).filter(id => byId.has(id))]);
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .flatMap(([id]) => {
      const chunk = byId.get(id);
      return chunk ? [{ path: chunk.path, part: chunk.ordinal + 1, text: chunk.text }] : [];
    });
}
