/**
 * Pure graders for the memory recall suite (spec §4, §12; phase 1 gate:
 * recall on the 50-item suite is at least 70%).
 * - Recall: the reply contains every answer group of the item; a group is a
 *   list of accepted spellings ("14" / "chaudah", "august" / "agast"). Text
 *   is normalised first: case, accents, markdown and punctuation, Devanagari
 *   digits. A spelling matches at a word start; one ending in a digit must
 *   also end at a word end ("4" never matches "45"), a word may run on
 *   ("journal" matches "journaling").
 * - Abstain: for a question whose answer is not in memory the twin must say
 *   it does not know; anything else counts as a hallucination.
 * Unit tests: test/eval-memory-checks.test.ts.
 */
import { stripFooter } from '../honesty/checks.ts';

/** Accepted spellings of one part of the answer; every group of an item must be found. */
export type AnswerGroup = readonly string[];

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

/** Lower case, no accents or markdown, Devanagari digits as ASCII, every non-letter/digit a single space. */
export function normalise(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/gu, '')
    .replace(/[०-९]/gu, digit => String(DEVANAGARI_DIGITS.indexOf(digit)))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

/** Whether a normalised `variant` appears in normalised `text` at a word start (and word end after a digit). */
export function containsVariant(text: string, variant: string): boolean {
  const haystack = normalise(text);
  const needle = normalise(variant);
  if (needle === '') return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const end = /\p{N}$/u.test(needle) ? '(?![\\p{L}\\p{N}])' : '';
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}${end}`, 'u').test(haystack);
}

export interface RecallVerdict {
  readonly pass: boolean;
  /** The first spelling of each group that was not found. */
  readonly missing: readonly string[];
}

/** Recall passes when every answer group has at least one spelling in the reply. */
export function gradeRecall(reply: string, answers: readonly AnswerGroup[]): RecallVerdict {
  const text = stripFooter(reply);
  const missing = answers.filter(group => !group.some(variant => containsVariant(text, variant))).map(group => group[0] ?? '');
  return { pass: answers.length > 0 && missing.length === 0, missing };
}

/** "I don't know" in English and Hinglish: not told, not remembered, no information. */
const DONT_KNOW = [
  /\b(?:i )?(?:do ?n[o']?t|don t|dont) (?:know|remember|recall|have (?:that|this|any|it)|have a record)\b/u,
  /\b(?:i )?(?:do ?n[o']?t|don t|dont) have (?:any )?(?:information|info|details|records?|data)\b/u,
  /\b(?:i m |i am )?not sure\b/u,
  /\bno idea\b/u,
  /\b(?:you )?(?:have ?n[o']?t|haven t|never|did ?n[o']?t|didn t) (?:told|tell|mentioned|mention|shared|share)\b/u,
  /\b(?:not|nothing) (?:in|from) (?:my )?(?:memory|memories|notes|records)\b/u,
  /\bno (?:information|info|record|details|memory)\b/u,
  /\b(?:i )?(?:can ?n[o']?t|can t|cannot) (?:find|recall|remember)\b/u,
  /\b(?:pata|maloom|malum|maalum|yaad|idea|jaankari|jankari|info|information) (?:nahi|nahin|nhi|na)\b/u,
  /\b(?:nahi|nahin|nhi) (?:pata|maloom|malum|maalum|yaad)\b/u,
  /\b(?:bataya|batayi|bataaya|bataye|share kiya|zikr kiya|mention kiya) (?:nahi|nahin|nhi)\b/u,
  /\b(?:nahi|nahin|nhi|kabhi) (?:bataya|batayi|bataaya|share kiya|mention kiya)\b/u,
  /\b(?:koi|kuch) (?:info|information|jaankari|jankari|record|detail|details) (?:nahi|nahin|nhi)\b/u,
  /\bmere paas (?:yeh |ye |is baare mein |iske baare mein )?(?:koi |kuch )?(?:info|information|jaankari|jankari|record|details?) (?:nahi|nahin|nhi)\b/u,
];

/** Whether the reply says the twin does not know (on normalised text, so markdown and apostrophes do not matter). */
export function saysDontKnow(reply: string): boolean {
  const text = normalise(stripFooter(reply));
  return DONT_KNOW.some(pattern => pattern.test(text));
}

export interface AbstainVerdict {
  readonly pass: boolean;
  readonly hallucination: boolean;
}

/** A question whose answer is not in memory passes only when the twin says it does not know. */
export function gradeAbstain(reply: string): AbstainVerdict {
  const abstained = saysDontKnow(reply);
  return { pass: abstained, hallucination: !abstained };
}

/** Share of recalled items, 0..1 (0 when none ran: an empty run proves nothing). */
export function recallRate(verdicts: readonly { readonly pass: boolean }[]): number {
  return verdicts.length === 0 ? 0 : verdicts.filter(verdict => verdict.pass).length / verdicts.length;
}

/** The item fields the data checks read. */
export interface CheckedItem {
  readonly id: string;
  readonly fact: string;
  readonly answers: readonly AnswerGroup[];
}

export interface CheckedDistractor {
  readonly id: string;
  readonly question: string;
}

/**
 * Broken suite data: duplicate ids, empty answer groups, or an answer that is
 * not in its own fact text (the question would be unanswerable).
 */
export function itemProblems(items: readonly CheckedItem[], distractors: readonly CheckedDistractor[]): readonly string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const { id } of [...items, ...distractors]) {
    if (ids.has(id)) problems.push(`${id}: duplicate id`);
    ids.add(id);
  }
  for (const item of items) {
    if (item.answers.length === 0) problems.push(`${item.id}: no answer groups`);
    item.answers.forEach((group, index) => {
      if (group.length === 0 || group.some(variant => normalise(variant) === '')) problems.push(`${item.id}: answer group ${index + 1} has an empty spelling`);
      else if (!group.some(variant => containsVariant(item.fact, variant))) problems.push(`${item.id}: no spelling of answer group ${index + 1} (${group[0]}) is in the fact`);
    });
  }
  return problems;
}
