/**
 * What a trace may hold (spec §13, CONTRIBUTING "Logs and diagnostics"): ids,
 * codes, counts, timings and short labels. Never prompts, replies, tool
 * arguments or memory text. Anything that `looksSecret` is redacted; free-text
 * fields (need, detail, text, …) are dropped whatever they say, so a private
 * vault item can never reach `traces.db` through a ledger note.
 */
import { looksSecret } from '../../storage/memory-store.ts';
import type { TraceAttrs } from '../../storage/traces.ts';
import { secretFrom } from '../memory/secrets.ts';

const MAX_STRING = 80;
const MAX_LABEL = 100;
const MAX_KEYS = 16;
const KEY = /^[A-Za-z_][\w.]{0,39}$/u;

/** Payload keys whose values are free text from the owner, a model or a tool: never stored. */
const FREE_TEXT_KEYS = new Set([
  'text', 'content', 'prompt', 'request', 'reply', 'response', 'utterance', 'message', 'summary', 'need',
  'why', 'detail', 'question', 'answer', 'task', 'arguments', 'args', 'input', 'output', 'note', 'reasons',
  'query', 'title', 'body', 'draft',
]);

/** Credentials that `looksSecret` does not catch in a one-line label ("Authorization: Bearer …"). */
const CREDENTIAL = /\b(?:bearer|authorization|api[_ -]?key|passw(?:or)?d|token|secret)\b/iu;

export const REDACTED = '[redacted]';
export const OMITTED = '[omitted]';

/** A short, secret-free string, or `REDACTED`. */
export function safeText(value: string, max = MAX_STRING): string {
  const clean = value.replace(/\s+/gu, ' ').trim();
  if (looksSecret(clean) || CREDENTIAL.test(clean)) return REDACTED;
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

/** A tool or step label as shown in the activity drawer, made safe to keep. */
export function safeLabel(label: string): string {
  return safeText(label, MAX_LABEL);
}

/**
 * Only primitive values under well-formed keys; free text dropped, other
 * strings redacted when secret and shortened, lists and objects reduced to
 * a count.
 */
export function safeAttrs(input: Readonly<Record<string, unknown>>): TraceAttrs {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(input).slice(0, MAX_KEYS)) {
    if (!KEY.test(key)) continue;
    if (typeof value === 'number') {
      if (Number.isFinite(value)) out[key] = Math.round(value * 1000) / 1000;
    } else if (typeof value === 'boolean') {
      out[key] = value;
    } else if (typeof value === 'string') {
      out[key] = FREE_TEXT_KEYS.has(key.toLowerCase()) ? OMITTED : safeText(value);
    } else if (Array.isArray(value)) {
      out[`${key}Count`] = value.length;
    } else if (value instanceof Set || value instanceof Map) {
      out[`${key}Count`] = value.size;
    }
  }
  return out;
}

/**
 * The request's first words for the trace list, or "(private)" when the
 * request looks like a secret or a "don't tell" (its words may be a vault item).
 */
export function requestPreview(prompt: string, incognito = false): string {
  if (incognito) return '(incognito)';
  if (looksSecret(prompt) || CREDENTIAL.test(prompt)) return '(private)';
  if (secretFrom(prompt, 'vyom').length > 0 || secretFrom(prompt, 'vyomara').length > 0) return '(private)';
  return safeText(prompt, 60);
}
