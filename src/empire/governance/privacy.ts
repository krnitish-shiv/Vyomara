/**
 * Privacy rules for the opt-in cloud helper (spec §10.2, ADR-0035). The cloud
 * service keeps every prompt and may sell it, so this is a wall, not advice:
 *
 * - Only the task text the twin wrote travels. No memory view, no session
 *   history, no identity card, no file contents (unless the twin pasted them
 *   into the task), no pictures, no tool definitions.
 * - The task is refused (`CLOUD_REFUSAL`, which the model sees as the tool
 *   error) when it looks like a secret (`looksSecret`), says who must not hear
 *   it (`secretFrom` for either twin), or reveals anything in either twin's
 *   private vault or kept secret from either twin (the leak matcher over
 *   `MemoryItemStore.forbiddenFor` for both twins).
 * - What passes is redacted: e-mail addresses, phone numbers and the owner's
 *   names become placeholders.
 *
 * Refusal reasons are short codes; the ledger records the code, never the text.
 */
import { findLeaks, overlapMatcher, type LeakMatcher } from '../memory/leak-check.ts';
import { secretFrom } from '../memory/secrets.ts';
import type { MemoryItem } from '../../storage/memory-items.ts';
import { looksSecret } from '../../storage/memory-store.ts';

/** What the model sees when a task may not leave the Mac. */
export const CLOUD_REFUSAL = 'This task contains private information; do it locally.';

/** The delegate tool caps a task at 3,000 characters; the cloud gets no more than that. */
export const MAX_CLOUD_TASK_CHARS = 3_000;

export type CloudRefusalReason = 'empty' | 'too-long' | 'secret' | 'kept-secret' | 'private-memory';

export type CloudPreparation =
  | { readonly ok: true; readonly text: string; readonly redactions: number }
  | { readonly ok: false; readonly reason: CloudRefusalReason };

export interface CloudPrivacyInputs {
  /** Everything either twin must not reveal: both private vaults and every kept-secret item. */
  readonly forbidden: readonly MemoryItem[];
  /** The owner's names (and family names) to redact. */
  readonly ownerNames?: readonly string[];
  readonly matcher?: LeakMatcher;
}

const EMAIL = /\b[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}\b/gu;
/** International or Indian-style numbers: 10+ digits with optional +, spaces, dashes, brackets. */
const PHONE = /(?<![\p{L}\p{N}])\+?\d[\d ()-]{8,16}\d(?![\p{L}\p{N}])/gu;

/** Decides whether `task` may go to the cloud, and returns the redacted text when it may. */
export async function prepareForCloud(task: string, inputs: CloudPrivacyInputs): Promise<CloudPreparation> {
  const text = task.trim();
  if (text === '') return { ok: false, reason: 'empty' };
  if (text.length > MAX_CLOUD_TASK_CHARS) return { ok: false, reason: 'too-long' };
  if (looksSecret(text)) return { ok: false, reason: 'secret' };
  if (secretFrom(text, 'vyom').length > 0 || secretFrom(text, 'vyomara').length > 0) return { ok: false, reason: 'kept-secret' };
  if ((await findLeaks(text, inputs.forbidden, inputs.matcher ?? overlapMatcher)).length > 0) return { ok: false, reason: 'private-memory' };
  return redact(text, inputs.ownerNames ?? []);
}

/** Replaces e-mail addresses, phone numbers and the given names with placeholders. */
export function redact(text: string, names: readonly string[]): { readonly ok: true; readonly text: string; readonly redactions: number } {
  let count = 0;
  const swap = (pattern: RegExp, label: string) => (input: string): string => input.replace(pattern, (match) => {
    // A phone must have at least ten digits; shorter runs are years, prices or counts.
    if (label === '[phone]' && match.replace(/\D/gu, '').length < 10) return match;
    count += 1;
    return label;
  });
  let out = swap(EMAIL, '[email]')(text);
  out = swap(PHONE, '[phone]')(out);
  for (const name of uniqueNames(names)) {
    out = swap(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, 'giu'), '[name]')(out);
  }
  return { ok: true, text: out, redactions: count };
}

/** Both twins' forbidden lists, without duplicates (an item can be both private and kept secret). */
export function forbiddenForBoth(lists: readonly (readonly MemoryItem[])[]): readonly MemoryItem[] {
  const seen = new Map<string, MemoryItem>();
  for (const list of lists) for (const item of list) seen.set(item.id, item);
  return [...seen.values()];
}

/**
 * The owner's names as remembered ("my name is Ravi", "mera naam Ravi hai",
 * "my wife Priya"). Capitalised words only; a simple rule, read locally.
 */
export function ownerNamesFrom(items: readonly MemoryItem[]): readonly string[] {
  const found: string[] = [];
  const patterns = [
    /\b(?:[Mm]y name is|I am called|[Cc]all me|[Oo]wner(?:'s)? name is)\s+(\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)?)/gu,
    /\b[Mm]era naam\s+(\p{Lu}\p{L}+(?:\s+\p{Lu}\p{L}+)?)/gu,
    /\b[Mm]y\s+(?:wife|husband|son|daughter|mother|father|mom|dad|brother|sister|friend|boss|manager)(?:'s name is|,| is called| named)?\s+(\p{Lu}\p{L}+)/gu,
  ];
  for (const item of items) {
    if (item.subject !== 'user') continue;
    for (const source of [item.text, item.textRaw ?? '']) {
      for (const pattern of patterns) for (const match of source.matchAll(pattern)) if (match[1]) found.push(match[1]);
    }
  }
  return uniqueNames(found).slice(0, 50);
}

function uniqueNames(names: readonly string[]): readonly string[] {
  const out = new Map<string, string>();
  for (const name of names) {
    const clean = name.trim();
    // Very short names would redact ordinary words.
    if (clean.length >= 3 && clean.length <= 60) out.set(clean.toLowerCase(), clean);
  }
  // Longer names first, so "Ravi Kumar" is replaced before "Ravi".
  return [...out.values()].sort((left, right) => right.length - left.length);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&').replace(/\s+/gu, '\\s+');
}
