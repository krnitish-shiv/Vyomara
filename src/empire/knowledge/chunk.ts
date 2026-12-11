/**
 * Splitting a file's text into overlapping chunks for the file knowledge index
 * (spec §4.3). Chunks aim at ~1,000 characters and end at a paragraph, line,
 * sentence or word break when one is near, so a snippet reads as text. The
 * overlap keeps a fact that straddles a boundary findable from either side.
 */

export const CHUNK_TARGET_CHARS = 1_000;
export const CHUNK_MIN_CHARS = 800;
export const CHUNK_MAX_CHARS = 1_200;
export const CHUNK_OVERLAP_CHARS = 150;

export interface ChunkOptions {
  /** Most chunks for one file; the rest of the text is left out and reported. */
  readonly maxChunks: number;
}

export interface ChunkResult {
  readonly chunks: readonly string[];
  /** True when the text had more than `maxChunks` chunks. */
  readonly truncated: boolean;
}

/** Collapses runs of spaces and blank lines (PDF text is full of them); keeps paragraph breaks. */
export function tidyText(text: string): string {
  return text
    .replace(/\r\n?/gu, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, ' ')
    .replace(/[ \t ]+/gu, ' ')
    .replace(/ *\n */gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

/** Where to end a chunk that starts at `start`: the best break in [start+min, start+max]. */
function breakPoint(text: string, start: number): number {
  const hardEnd = Math.min(text.length, start + CHUNK_MAX_CHARS);
  if (hardEnd === text.length) return hardEnd;
  const window = text.slice(start + CHUNK_MIN_CHARS, hardEnd);
  for (const pattern of [/\n\n/gu, /\n/gu, /[.!?।](?=\s)/gu, /\s/gu]) {
    let best = -1;
    for (const match of window.matchAll(pattern)) {
      const at = (match.index ?? 0) + match[0].length;
      // Prefer the break closest to the target size.
      if (best < 0 || Math.abs(CHUNK_MIN_CHARS + at - CHUNK_TARGET_CHARS) < Math.abs(CHUNK_MIN_CHARS + best - CHUNK_TARGET_CHARS)) best = at;
    }
    if (best >= 0) return start + CHUNK_MIN_CHARS + best;
  }
  return hardEnd;
}

/** Where the next chunk starts: `overlap` characters back, moved forward to a word start. */
function nextStart(text: string, end: number): number {
  let start = Math.max(0, end - CHUNK_OVERLAP_CHARS);
  const space = text.slice(start, end).search(/\s/u);
  if (space >= 0 && start + space + 1 < end) start += space + 1;
  return start;
}

/** Splits tidied text into chunks of 800–1,200 characters with ~150 characters of overlap. */
export function chunkText(raw: string, options: ChunkOptions): ChunkResult {
  const text = tidyText(raw);
  const chunks: string[] = [];
  if (text === '' || options.maxChunks < 1) return { chunks, truncated: text !== '' };
  let start = 0;
  while (start < text.length) {
    if (chunks.length >= options.maxChunks) return { chunks, truncated: true };
    const end = breakPoint(text, start);
    const chunk = text.slice(start, end).trim();
    if (chunk !== '') chunks.push(chunk);
    if (end >= text.length) break;
    start = nextStart(text, end);
  }
  return { chunks, truncated: false };
}
