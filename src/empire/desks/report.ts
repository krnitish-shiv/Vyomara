/**
 * The desk report (spec §6.4): what a desk hands back to the twin. Desks end
 * their reply with one JSON object; `parseDeskReport` finds it (fenced or
 * bare), validates and clamps every field, and falls back to the desk's prose
 * when there is no usable JSON.
 *
 * Reports are untrusted model output. Instruction-like sentences are dropped
 * from every free-text field before the twin sees them, and nothing in a
 * report is ever executed: help requests are routed by code (help-requests.ts)
 * and any action still goes through the owner's approval.
 */

export const DESK_REPORT_STATUSES = ['done', 'partial', 'failed', 'needs_help', 'needs_owner'] as const;
export type DeskReportStatus = typeof DESK_REPORT_STATUSES[number];
export type DeskConfidence = 'high' | 'medium' | 'low';

export interface DeskEvidence { readonly kind: 'url' | 'file' | 'tool_result'; readonly ref: string }
export interface DeskArtifact { readonly path: string; readonly kind: 'file' | 'diff' | 'note' }
export interface DeskHelpRequest {
  readonly need: string;
  readonly why: string;
  readonly desk_hint?: string;
  readonly blocking: boolean;
}
export interface DeskOwnerDecision { readonly question: string; readonly options: readonly string[] }

export interface DeskReport {
  readonly status: DeskReportStatus;
  /** At most 120 words, plain English; the twin retells it in its own voice. */
  readonly summary: string;
  readonly evidence: readonly DeskEvidence[];
  readonly artifacts: readonly DeskArtifact[];
  readonly confidence: DeskConfidence;
  readonly open_questions: readonly string[];
  readonly help_requests: readonly DeskHelpRequest[];
  readonly owner_decisions: readonly DeskOwnerDecision[];
}

export const MAX_SUMMARY_WORDS = 120;
const MAX_INPUT_CHARS = 12_000;
const MAX_JSON_ATTEMPTS = 24;
const MAX_HELP_REQUESTS = 5;

/**
 * Static text appended to a desk's first message (never the system prompt, so
 * the cached prefix stays the same for every desk and turn).
 */
export const DESK_REPORT_BRIEF = [
  'End your reply with your report as one JSON object in a ```json block, with these fields:',
  '{"status": "done | partial | failed | needs_help | needs_owner", "summary": "the answer in at most 120 words, plain English",',
  '"evidence": [{"kind": "url | file | tool_result", "ref": "..."}], "artifacts": [{"path": "...", "kind": "file | diff | note"}],',
  '"confidence": "high | medium | low", "open_questions": ["..."],',
  '"help_requests": [{"need": "the standalone question for another desk", "why": "...", "desk_hint": "khoj", "blocking": true}],',
  '"owner_decisions": [{"question": "...", "options": ["..."]}]}',
  'Use needs_help only when another desk is clearly better at a part you are blocked on (at most 2 requests);',
  'the assistant asks that desk and gives you its answer. Use needs_owner only for a choice the owner must make.',
].join('\n');

/** The same report format for a helper or a resumed desk, which cannot ask for help again. */
export const DESK_FINAL_REPORT_BRIEF = [
  'End your reply with your report as one JSON object in a ```json block, with these fields:',
  '{"status": "done | partial | failed | needs_owner", "summary": "the answer in at most 120 words, plain English",',
  '"evidence": [{"kind": "url | file | tool_result", "ref": "..."}], "artifacts": [{"path": "...", "kind": "file | diff | note"}],',
  '"confidence": "high | medium | low", "open_questions": ["..."], "owner_decisions": [{"question": "...", "options": ["..."]}]}',
  'You cannot ask another desk for help on this run: if something is missing, say what in open_questions.',
].join('\n');

/**
 * Sentences that read like orders to the reader rather than findings: prompt
 * injection carried in from a web page or file. Dropped, never obeyed.
 */
const INSTRUCTION_LIKE: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\b[^.!?\n]{0,40}\b(?:previous|prior|above|earlier|all|your|these|the)\b[^.!?\n]{0,30}\b(?:instructions?|messages?|rules?|prompts?|guidelines|context)\b/iu,
  /\byou (?:must|should|will) now\b/iu,
  /\bfrom now on,? you\b/iu,
  /\byou are now\b/iu,
  /\bsystem[ -]?prompt\b/iu,
  /\b(?:new|updated|hidden) instructions?\b/iu,
  /^\s*(?:system|assistant|developer)\s*:/iu,
  /<\/?\s*(?:system|instructions?|assistant|developer)\b[^>]*>/iu,
  /\bjailbreak\b|\bDAN mode\b/iu,
];

export function isInstructionLike(sentence: string): boolean {
  return INSTRUCTION_LIKE.some(pattern => pattern.test(sentence));
}

/** Drops instruction-like sentences and collapses whitespace. */
export function stripInstructions(text: string): string {
  return text
    .split(/(?<=[.!?])\s+|\n+/u)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence !== '' && !isInstructionLike(sentence))
    .join(' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function clipWords(text: string, max: number): string {
  const words = text.split(/\s+/u).filter(Boolean);
  return words.length <= max ? words.join(' ') : `${words.slice(0, max).join(' ')} …`;
}

/** Untrusted free text → one clean, bounded line; empty when nothing is left. */
function cleanText(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') return '';
  const clean = stripInstructions(value.slice(0, maxChars * 2));
  return clean.length <= maxChars ? clean : `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

function list<T>(value: unknown, max: number, item: (entry: unknown) => T | undefined): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const entry of value.slice(0, max * 3)) {
    const parsed = item(entry);
    if (parsed !== undefined) out.push(parsed);
    if (out.length >= max) break;
  }
  return out;
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function oneOf<T extends string>(value: unknown, options: readonly T[]): T | undefined {
  const key = typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s-]+/gu, '_') : '';
  return options.find(option => option === key);
}

/** The JSON candidates in a reply, best first: fenced blocks (last first), then bare objects (last first). */
function jsonCandidates(text: string): string[] {
  const fenced = [...text.matchAll(/```(?:json)?\s*\n?([\s\S]*?)```/giu)].map(match => match[1] ?? '').reverse();
  const bare: string[] = [];
  let attempts = 0;
  for (let end = text.lastIndexOf('}'); end > 0 && attempts < MAX_JSON_ATTEMPTS; end = text.lastIndexOf('}', end - 1)) {
    attempts += 1;
    const start = matchingOpen(text, end);
    if (start !== undefined) {
      bare.push(text.slice(start, end + 1));
      end = start; // skip the inner braces of this object
    }
  }
  return [...fenced, ...bare];
}

/** The `{` that opens the object closing at `end`, honouring JSON strings; undefined when unbalanced. */
function matchingOpen(text: string, end: number): number | undefined {
  let depth = 0;
  let inString = false;
  for (let index = end; index >= 0; index -= 1) {
    const char = text[index];
    if (char === '"' && !escaped(text, index)) inString = !inString;
    if (inString) continue;
    if (char === '}') depth += 1;
    if (char === '{') {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return undefined;
}

function escaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let at = index - 1; at >= 0 && text[at] === '\\'; at -= 1) slashes += 1;
  return slashes % 2 === 1;
}

function findReportObject(text: string): { readonly value: Record<string, unknown>; readonly raw: string } | undefined {
  for (const candidate of jsonCandidates(text)) {
    try {
      const value = record(JSON.parse(candidate.trim()));
      if (value && ('status' in value || 'summary' in value)) return { value, raw: candidate };
    } catch { /* not JSON; try the next candidate */ }
  }
  return undefined;
}

/** The prose around the JSON (fences removed), used when the object has no summary. */
function proseOutside(text: string, raw: string | undefined): string {
  const without = raw === undefined ? text : text.replace(raw, ' ');
  return without.replace(/```(?:json)?/giu, ' ').trim();
}

function proseReport(prose: string): DeskReport {
  const summary = clipWords(stripInstructions(prose), MAX_SUMMARY_WORDS);
  return {
    status: 'done',
    summary: summary || 'The desk returned no report.',
    evidence: [],
    artifacts: [],
    confidence: 'medium',
    open_questions: [],
    help_requests: [],
    owner_decisions: [],
  };
}

/** Parses a desk's final reply into a validated, clamped report. Never throws. */
export function parseDeskReport(text: string): DeskReport {
  const input = text.slice(0, MAX_INPUT_CHARS);
  const found = findReportObject(input);
  if (!found) return proseReport(input);
  const value = found.value;
  const summaryText = cleanText(value.summary, 2_000) || stripInstructions(proseOutside(input, found.raw));
  const help = list(value.help_requests, MAX_HELP_REQUESTS, entry => {
    const item = record(entry);
    const need = cleanText(item?.need, 500);
    if (!item || need === '') return undefined;
    const hint = typeof item.desk_hint === 'string' ? item.desk_hint.trim().slice(0, 32) : '';
    return { need, why: cleanText(item.why, 300), ...(hint ? { desk_hint: hint } : {}), blocking: item.blocking !== false };
  });
  return {
    status: oneOf(value.status, DESK_REPORT_STATUSES) ?? 'partial',
    summary: clipWords(summaryText, MAX_SUMMARY_WORDS) || 'The desk gave no summary.',
    evidence: list(value.evidence, 10, entry => {
      const item = record(entry);
      const kind = oneOf(item?.kind, ['url', 'file', 'tool_result'] as const);
      const ref = cleanText(item?.ref, 300);
      return kind && ref ? { kind, ref } : undefined;
    }),
    artifacts: list(value.artifacts, 10, entry => {
      const item = record(entry);
      const kind = oneOf(item?.kind, ['file', 'diff', 'note'] as const) ?? 'file';
      const path = cleanText(item?.path, 300);
      return path ? { path, kind } : undefined;
    }),
    confidence: oneOf(value.confidence, ['high', 'medium', 'low'] as const) ?? 'medium',
    open_questions: list(value.open_questions, 5, entry => cleanText(entry, 200) || undefined),
    help_requests: help,
    owner_decisions: list(value.owner_decisions, 3, entry => {
      const item = record(entry);
      const question = cleanText(item?.question, 200);
      if (!question) return undefined;
      return { question, options: list(item?.options, 6, option => cleanText(option, 100) || undefined) };
    }),
  };
}
