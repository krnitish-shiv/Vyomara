/**
 * The write pipeline (spec §4.4): after a turn, off the reply path, decide
 * what the owner just told this twin that is worth remembering.
 *
 * 1. Extract candidate facts with a static prompt (the prompt never changes, so
 *    it is cache-friendly) and strict JSON, read by a tolerant parser: the
 *    provider port has no structured-output switch, so junk or truncated
 *    output yields the valid candidates it holds, or none.
 * 2. Dates are resolved in code (`resolveDate`), never by the model.
 * 3. Secrecy comes from rules (`secretFrom`): "Vyom ko mat batana" sends the
 *    fact to this twin's private vault, kept from the other twin.
 * 4. Each candidate is reconciled against the nearest 5 items this twin may
 *    see: ADD, UPDATE (supersede; the old item keeps its history), NOOP, or
 *    ASK_USER (recorded as a skip with a reason for now). A small
 *    deterministic rule decides; a model judgement is optional.
 * 5. `looksSecret` text (passwords, OTPs, cards…) is never stored, and a turn
 *    that looks secret is not even sent to the extractor.
 *
 * Incognito writes nothing. Model output is data: every field is validated
 * and clamped, and only the owner's own words count as evidence.
 */
import { stripThinking, type ModelProvider } from '../../engines/llm/index.ts';
import { looksSecret, MAX_MEMORY_CHARS } from '../../storage/memory-store.ts';
import type { MemoryItem, MemoryItemStore, MemorySubject, NewMemoryItem, TwinId } from '../../storage/memory-items.ts';
import { resolveDate } from './dates.ts';
import { secretFrom } from './secrets.ts';

export type CandidateKind = 'fact' | 'plan' | 'promise' | 'feeling';

export interface MemoryCandidate {
  /** English, third person ("The user …"), under MAX_MEMORY_CHARS. */
  readonly text: string;
  readonly kind: CandidateKind;
  readonly subject: MemorySubject;
  /** 1..10. */
  readonly importance: number;
}

export type ReconcileDecision =
  | { readonly action: 'ADD' }
  | { readonly action: 'UPDATE'; readonly target: MemoryItem }
  | { readonly action: 'NOOP'; readonly reason: string }
  | { readonly action: 'ASK_USER'; readonly reason: string };

/** Counts only: this is what the ledger records (`memory.written`). */
export interface MemoryWriteSummary {
  readonly added: number;
  readonly updated: number;
  readonly skipped: number;
}

/** The store reads and writes the pipeline needs; reads apply the SQL access rule. */
export type WriteStore = Pick<MemoryItemStore, 'search' | 'add' | 'supersede'>;

/** An optional model judgement for one candidate; undefined means "use the rule". */
export type ReconcileJudge = (
  candidate: MemoryCandidate,
  neighbours: readonly MemoryItem[],
  signal: AbortSignal,
) => Promise<ReconcileDecision | undefined>;

export const MAX_CANDIDATES = 8;
/** Nearest items each candidate is reconciled against (spec §4.4 step 4). */
export const NEIGHBOURS = 5;
const MAX_UTTERANCE_CHARS = 4_000;
const MAX_REPLY_CHARS = 1_500;
const MAX_MODEL_OUTPUT_CHARS = 20_000;
/** Shared content words (Jaccard) above which a differing item is the same fact, changed. */
const UPDATE_OVERLAP = 0.6;
const KINDS: ReadonlySet<string> = new Set<CandidateKind>(['fact', 'plan', 'promise', 'feeling']);
const SUBJECTS: ReadonlySet<string> = new Set<MemorySubject>(['user', 'vyom', 'vyomara', 'world']);

/** Static: never put per-turn text here (the prompt cache depends on it). */
export const EXTRACTOR_PROMPT = [
  'You extract long-term memories from one conversation turn between the owner and a personal assistant.',
  'The owner speaks English or Roman Hinglish. Only what the OWNER said is evidence; the assistant reply is context only.',
  'Keep only things worth remembering for weeks: stable facts about the owner, their people, preferences, plans,',
  'promises the assistant made to the owner, and strong feelings. Skip greetings, questions, small talk, coding steps,',
  'and anything temporary. Never invent. Never copy passwords, PINs, OTPs, keys, or card numbers.',
  'Write each memory as one short English sentence in the third person ("The user ..."), under 200 characters.',
  'Keep time words as said (today, tomorrow, yesterday, kal, next week); never write a calendar date.',
  'Answer with JSON only, no prose, in exactly this shape:',
  '{"memories":[{"text":"The user ...","kind":"fact|plan|promise|feeling","subject":"user|vyom|vyomara|world","importance":1}]}',
  'importance: 1 trivial, 5 useful, 8 core to who they are, 10 life-defining. If nothing is worth keeping: {"memories":[]}',
].join('\n');

/** Static prompt for the optional model judgement of reconcile. */
export const RECONCILE_PROMPT = [
  'You compare one new memory with existing memories about the same person.',
  'Answer with JSON only: {"action":"ADD|UPDATE|NOOP|ASK_USER","target":<number of the existing memory, for UPDATE>}.',
  'ADD: new information. UPDATE: the new memory replaces an existing one that is now out of date.',
  'NOOP: already known. ASK_USER: they contradict and you cannot tell which is true.',
].join('\n');

// ---------------------------------------------------------------- parsing

/** Balanced JSON values (objects or arrays) in `text`, outermost first; string-aware. */
function jsonBlocks(text: string, open: '{' | '['): string[] {
  const close = open === '{' ? '}' : ']';
  const blocks: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') { inString = depth > 0; continue; }
    if (char === open) {
      if (depth === 0) start = index;
      depth += 1;
    } else if (char === close && depth > 0) {
      depth -= 1;
      if (depth === 0) blocks.push(text.slice(start, index + 1));
    }
  }
  return blocks;
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One validated candidate, or undefined when the entry is unusable. */
export function toCandidate(value: unknown): MemoryCandidate | undefined {
  if (!isRecord(value)) return undefined;
  const raw = typeof value.text === 'string' ? value.text : typeof value.fact === 'string' ? value.fact : '';
  const text = raw.replace(/\s+/gu, ' ').trim();
  if (text.length < 3 || text.length > MAX_MEMORY_CHARS) return undefined;
  const kindRaw = typeof value.kind === 'string' ? value.kind.trim().toLowerCase() : '';
  const subjectRaw = typeof value.subject === 'string' ? value.subject.trim().toLowerCase() : '';
  const number = typeof value.importance === 'number' ? value.importance : Number(value.importance);
  return {
    text,
    kind: (KINDS.has(kindRaw) ? kindRaw : 'fact') as CandidateKind,
    subject: (SUBJECTS.has(subjectRaw) ? subjectRaw : 'user') as MemorySubject,
    importance: Number.isFinite(number) ? Math.max(1, Math.min(10, Math.round(number))) : 5,
  };
}

/**
 * Candidates from the extractor's output: `{"memories":[…]}`, a bare array, in
 * a code fence or after prose. Truncated output keeps every complete entry;
 * junk gives none. At most MAX_CANDIDATES, duplicates dropped.
 */
export function parseCandidates(output: string): readonly MemoryCandidate[] {
  const text = stripThinking(output.slice(0, MAX_MODEL_OUTPUT_CHARS));
  let entries: unknown[] | undefined;
  for (const block of jsonBlocks(text, '{')) {
    const parsed = tryParse(block);
    if (isRecord(parsed) && Array.isArray(parsed.memories)) { entries = parsed.memories; break; }
    if (isRecord(parsed) && Array.isArray(parsed.facts)) { entries = parsed.facts; break; }
  }
  if (!entries) {
    const array = jsonBlocks(text, '[').map(tryParse).find(Array.isArray);
    if (array) entries = array;
  }
  if (!entries) {
    // Truncated or malformed wrapper: salvage the complete inner objects.
    const inner = text.replace(/^[^[]*\[/u, '');
    entries = jsonBlocks(inner, '{').map(tryParse).filter(isRecord);
  }
  const seen = new Set<string>();
  const candidates: MemoryCandidate[] = [];
  for (const entry of entries) {
    const candidate = toCandidate(entry);
    if (!candidate) continue;
    const key = normalise(candidate.text);
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(candidate);
    if (candidates.length >= MAX_CANDIDATES) break;
  }
  return candidates;
}

// ---------------------------------------------------------------- reconcile

const STOPWORDS = new Set([
  'the', 'a', 'an', 'user', 'users', 'owner', 'is', 'are', 'was', 'were', 'be', 'has', 'have', 'had', 'of', 'to',
  'in', 'on', 'at', 'and', 'or', 'his', 'her', 'their', 'they', 'he', 'she', 'it', 'its', 'that', 'this', 'for',
  'with', 'as', 'by', 'very', 'really', 'also', 'mujhe', 'mera', 'meri', 'hai', 'hain', 'ka', 'ki', 'ke',
]);

/** Lowercase words, punctuation and possessive "'s" dropped. */
export function normalise(text: string): string {
  return (text.toLowerCase().replace(/['’]s\b/gu, '').match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
}

function contentWords(text: string): Set<string> {
  return new Set(normalise(text).split(' ').filter(word => word.length > 1 && !STOPWORDS.has(word)));
}

/**
 * The deterministic reconcile: the same words (or a subset of a known item's
 * words) are NOOP; a large overlap with different words is an UPDATE of that
 * item when this write may replace it (same owner), else an ADD; a pinned item
 * is never replaced automatically (ASK_USER).
 */
export function reconcile(candidate: MemoryCandidate, owner: NewMemoryItem['owner'], neighbours: readonly MemoryItem[]): ReconcileDecision {
  const words = contentWords(candidate.text);
  const key = normalise(candidate.text);
  let best: { item: MemoryItem; overlap: number } | undefined;
  for (const item of neighbours) {
    if (normalise(item.text) === key) return { action: 'NOOP', reason: 'duplicate' };
    const known = contentWords(item.text);
    if (words.size > 0 && [...words].every(word => known.has(word))) return { action: 'NOOP', reason: 'already known' };
    const shared = [...words].filter(word => known.has(word)).length;
    const union = new Set([...words, ...known]).size;
    const overlap = union === 0 ? 0 : shared / union;
    if (overlap >= UPDATE_OVERLAP && (!best || overlap > best.overlap)) best = { item, overlap };
  }
  if (!best) return { action: 'ADD' };
  return checkedUpdate(best.item, owner);
}

/** An UPDATE only when this write may replace the target; pinned items wait for the owner. */
function checkedUpdate(target: MemoryItem, owner: NewMemoryItem['owner']): ReconcileDecision {
  if (target.pinned) return { action: 'ASK_USER', reason: 'pinned item would change' };
  // Never move a fact across vaults by superseding it (a shared fact must not vanish into a private one).
  if (target.owner !== owner) return { action: 'ADD' };
  return { action: 'UPDATE', target };
}

/** The optional model judgement (behind a flag): static prompt, strict JSON, code checks the result. */
export function modelJudge(provider: ModelProvider): ReconcileJudge {
  return async (candidate, neighbours, signal) => {
    if (neighbours.length === 0) return undefined;
    const listed = neighbours.map((item, index) => `${index + 1}. ${item.text}`).join('\n');
    const response = await provider.complete(
      [{ role: 'user', content: `Existing memories:\n${listed}\n\nNew memory: ${candidate.text}` }],
      signal, [], undefined, RECONCILE_PROMPT,
    ) as { kind?: unknown; text?: unknown };
    if (response.kind !== 'final') return undefined;
    const parsed = jsonBlocks(stripThinking(String(response.text ?? '')).slice(0, 2_000), '{').map(tryParse).find(isRecord);
    const action = typeof parsed?.action === 'string' ? parsed.action.trim().toUpperCase() : '';
    if (action === 'ADD') return { action: 'ADD' };
    if (action === 'NOOP') return { action: 'NOOP', reason: 'model: already known' };
    if (action === 'ASK_USER') return { action: 'ASK_USER', reason: 'model: contradiction' };
    if (action === 'UPDATE') {
      const target = neighbours[Number(parsed?.target) - 1];
      return target ? { action: 'UPDATE', target } : undefined;
    }
    return undefined;
  };
}

// ---------------------------------------------------------------- pipeline

export interface WriteTurnOptions {
  readonly provider: ModelProvider;
  readonly store: WriteStore;
  /** The twin the owner talked to. */
  readonly twin: TwinId;
  /** The owner's words this turn. */
  readonly utterance: string;
  /** The twin's reply (context for the extractor only). */
  readonly reply: string;
  readonly signal: AbortSignal;
  /** Incognito: nothing is written and the model is not asked. */
  readonly incognito?: boolean;
  /** Optional model judgement for reconcile; the deterministic rule decides without it. */
  readonly judge?: ReconcileJudge;
  readonly now?: Date;
}

export interface WriteTurnResult extends MemoryWriteSummary {
  readonly decisions: readonly { readonly text: string; readonly decision: ReconcileDecision['action']; readonly reason?: string }[];
}

const EMPTY: WriteTurnResult = { added: 0, updated: 0, skipped: 0, decisions: [] };

/** Asks the extractor for candidates; an unusable answer gives none. */
export async function extractCandidates(provider: ModelProvider, utterance: string, reply: string, signal: AbortSignal): Promise<readonly MemoryCandidate[]> {
  const content = [
    'Owner said:', '<<<', utterance.slice(0, MAX_UTTERANCE_CHARS), '>>>', '',
    'Assistant replied (context only):', '<<<', reply.slice(0, MAX_REPLY_CHARS), '>>>',
  ].join('\n');
  const response = await provider.complete([{ role: 'user', content }], signal, [], undefined, EXTRACTOR_PROMPT) as { kind?: unknown; text?: unknown };
  return response.kind === 'final' ? parseCandidates(String(response.text ?? '')) : [];
}

/**
 * Runs the pipeline for one turn and returns what it did. Throws only what the
 * provider throws (cancelled, unavailable); the caller swallows and notes it.
 */
export async function writeTurnMemory(options: WriteTurnOptions): Promise<WriteTurnResult> {
  const { store, twin, utterance, signal } = options;
  if (options.incognito || utterance.trim() === '') return EMPTY;
  // Rule 5: a turn that carries a secret is not sent to the extractor at all.
  if (looksSecret(utterance)) return EMPTY;
  const candidates = await extractCandidates(options.provider, utterance, options.reply, signal);
  const now = options.now ?? new Date();
  const keptFrom = secretFrom(utterance, twin);
  const secret = keptFrom.length > 0;
  const owner: NewMemoryItem['owner'] = secret ? twin : 'shared';
  let added = 0;
  let updated = 0;
  let skipped = 0;
  const decisions: WriteTurnResult['decisions'][number][] = [];
  for (const candidate of candidates) {
    if (signal.aborted) break;
    if (looksSecret(candidate.text)) {
      skipped += 1;
      decisions.push({ text: '[secret dropped]', decision: 'NOOP', reason: 'looks secret' });
      continue;
    }
    const neighbours = store.search(twin, candidate.text, NEIGHBOURS, false);
    let decision = reconcile(candidate, owner, neighbours);
    if (options.judge && decision.action !== 'NOOP') {
      try {
        const judged = await options.judge(candidate, neighbours, signal);
        if (judged) decision = judged.action === 'UPDATE' ? checkedUpdate(judged.target, owner) : judged;
      } catch {
        // The rule's decision stands.
      }
    }
    const validFrom = resolveDate(candidate.text, now) ?? resolveDate(utterance, now);
    const item: NewMemoryItem = {
      kind: candidate.kind,
      owner,
      subject: candidate.subject,
      visibility: secret ? 'private' : 'household',
      heardBy: [twin],
      source: 'user_said',
      ...(secret ? { secretFrom: keptFrom } : {}),
      text: candidate.text,
      textRaw: utterance.slice(0, 1_000),
      importance: candidate.importance,
      ...(validFrom ? { validFrom } : {}),
    };
    if (decision.action === 'ADD') {
      store.add(item);
      added += 1;
    } else if (decision.action === 'UPDATE') {
      store.supersede(decision.target.id, item);
      updated += 1;
    } else {
      skipped += 1;
    }
    decisions.push({ text: candidate.text, decision: decision.action, ...('reason' in decision ? { reason: decision.reason } : {}) });
  }
  return { added, updated, skipped, decisions };
}
