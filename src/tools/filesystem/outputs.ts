/** Output shapes, their validators, and the read window that fits the output budget. */
import { BINARY_CONTROL_CHARACTERS } from './schema.ts';
import { exactKeys, FilesystemToolError, isRecord, type ListOutput, type OperationOutput, type PathInput, type SearchOutput, type TreeOutput, validUnicode } from './shared.ts';
import type { TextSearchOutput } from './text-search.ts';

// ---------------------------------------------------------------------------
// Output shapes and validators
// ---------------------------------------------------------------------------

export interface ReadFileInput extends PathInput {
  readonly offset?: number;
  readonly limit?: number;
}

export interface ReadFileOutput {
  readonly content: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly totalLines: number;
  readonly truncated: boolean;
}

export interface EditFileInput extends PathInput {
  readonly old_text: string;
  readonly new_text: string;
  readonly replace_all?: boolean;
}

export interface NotebookInput extends PathInput {
  readonly cell: number;
  readonly source?: string;
  readonly action?: string;
  readonly cell_type?: string;
}

export interface MultiEditInput extends PathInput {
  readonly edits: string;
}

interface ParsedEdit {
  readonly old_text: string;
  readonly new_text: string;
  readonly replace_all?: boolean;
}

export function parseEdits(text: string): { readonly edits?: readonly ParsedEdit[]; readonly error?: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: 'edits must be a JSON array like [{"old_text": "a", "new_text": "b"}].' };
  }
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) return { error: 'edits must be a JSON array of 1-20 edits.' };
  for (const [index, edit] of value.entries()) {
    const item = edit as Record<string, unknown> | null;
    if (typeof item !== 'object' || item === null || typeof item.old_text !== 'string' || typeof item.new_text !== 'string') {
      return { error: `Edit ${index + 1} needs old_text and new_text strings.` };
    }
    if (item.old_text === '') return { error: `Edit ${index + 1}: old_text must not be empty.` };
    if (item.old_text === item.new_text) return { error: `Edit ${index + 1}: old_text and new_text are identical.` };
    if (item.replace_all !== undefined && typeof item.replace_all !== 'boolean') return { error: `Edit ${index + 1}: replace_all must be true or false.` };
    if (BINARY_CONTROL_CHARACTERS.test(item.new_text)) return { error: `Edit ${index + 1}: new_text must be text without binary control characters.` };
  }
  return { edits: value as ParsedEdit[] };
}

export function isListOutput(value: unknown): value is ListOutput {
  return isRecord(value) &&
    Array.isArray(value.entries) &&
    value.entries.every(entry =>
      isRecord(entry) &&
      typeof entry.name === 'string' &&
      ['file', 'directory', 'symlink', 'other'].includes(String(entry.type)) &&
      exactKeys(entry, ['name', 'type'])) &&
    typeof value.truncated === 'boolean' &&
    exactKeys(value, ['entries', 'truncated']);
}

export function isTreeOutput(value: unknown): value is TreeOutput {
  return isRecord(value) &&
    Array.isArray(value.entries) &&
    value.entries.every(entry =>
      isRecord(entry) &&
      typeof entry.name === 'string' &&
      typeof entry.path === 'string' &&
      Number.isSafeInteger(entry.depth) &&
      (entry.collapsed === undefined || entry.collapsed === true) &&
      ['file', 'directory', 'symlink', 'other'].includes(String(entry.type)) &&
      exactKeys(entry, ['name', 'path', 'type', 'depth', 'collapsed'])) &&
    typeof value.truncated === 'boolean' &&
    exactKeys(value, ['entries', 'truncated']);
}

export function isReadFileOutput(value: unknown): value is ReadFileOutput {
  return isRecord(value) &&
    typeof value.content === 'string' &&
    validUnicode(value.content) &&
    Number.isSafeInteger(value.startLine) &&
    Number.isSafeInteger(value.endLine) &&
    Number.isSafeInteger(value.totalLines) &&
    typeof value.truncated === 'boolean' &&
    exactKeys(value, ['content', 'startLine', 'endLine', 'totalLines', 'truncated']);
}

export function isSearchOutput(value: unknown): value is SearchOutput {
  return isRecord(value) &&
    Array.isArray(value.matches) &&
    value.matches.every(match =>
      isRecord(match) &&
      typeof match.path === 'string' &&
      (match.type === 'file' || match.type === 'directory') &&
      exactKeys(match, ['path', 'type'])) &&
    Number.isSafeInteger(value.scannedDirectories) &&
    Number.isSafeInteger(value.skippedDirectories) &&
    typeof value.truncated === 'boolean' &&
    exactKeys(value, ['matches', 'scannedDirectories', 'skippedDirectories', 'truncated']);
}

export function isTextSearchOutput(value: unknown): value is TextSearchOutput {
  return isRecord(value) &&
    Array.isArray(value.matches) &&
    value.matches.every(match =>
      isRecord(match) &&
      typeof match.path === 'string' &&
      Number.isSafeInteger(match.line) &&
      typeof match.text === 'string' &&
      exactKeys(match, ['path', 'line', 'text'])) &&
    Number.isSafeInteger(value.filesScanned) &&
    typeof value.truncated === 'boolean' &&
    (value.hint === undefined || typeof value.hint === 'string') &&
    exactKeys(value, value.hint === undefined ? ['matches', 'filesScanned', 'truncated'] : ['matches', 'filesScanned', 'truncated', 'hint']);
}

export function isOperationOutput(value: unknown): value is OperationOutput {
  return isRecord(value) &&
    (value.status === 'applied' || value.status === 'rejected') &&
    typeof value.operation === 'string' &&
    ['create-file', 'create-directory', 'edit-file', 'delete'].includes(value.operation) &&
    typeof value.path === 'string' &&
    exactKeys(value, ['status', 'operation', 'path']);
}

/** Select a window of lines that fits the tool-output budget. */
export function readFileWindow(
  content: string,
  offset: number | undefined,
  limit: number | undefined,
  maxChars: number,
): ReadFileOutput {
  const lines = content.split('\n');
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  const totalLines = content === '' ? 0 : lines.length;
  const startLine = Math.max(1, offset ?? 1);
  if (totalLines > 0 && startLine > totalLines) {
    throw new FilesystemToolError(
      `offset ${startLine} is beyond the end of the file (${totalLines} lines).`,
      'tool-failed',
    );
  }
  const wanted = Math.min(limit ?? 800, 2_000);
  // Leave room for the JSON envelope (keys, line numbers, flags).
  const budget = Math.max(64, maxChars - 160);
  const selected: string[] = [];
  let used = 0;
  for (let index = startLine - 1; index < totalLines && selected.length < wanted; index += 1) {
    const line = lines[index] ?? '';
    const cost = JSON.stringify(line).length + 1;
    if (used + cost > budget && selected.length > 0) break;
    selected.push(cost > budget ? `${line.slice(0, budget - 32)}… [line truncated]` : line);
    used += cost;
  }
  const endLine = totalLines === 0 ? 0 : startLine + selected.length - 1;
  return {
    content: selected.length === 0
      ? ''
      : selected.join('\n') + (endLine < totalLines || content.endsWith('\n') ? '\n' : ''),
    startLine: totalLines === 0 ? 0 : startLine,
    endLine,
    totalLines,
    truncated: endLine < totalLines,
  };
}
