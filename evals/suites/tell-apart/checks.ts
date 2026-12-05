/**
 * Pure graders for the twins tell-apart suite (spec §3.1, §12; phase 1 gate:
 * the tell-apart classifier reaches at least 90%).
 *
 * A blind, rule-based classifier reads one reply and decides which twin wrote
 * it from the identity cards' style markers (data/twins/*.json):
 * - Vyom: "yaar", short sentences, dry humour, straight to the point; male
 *   self-forms ("raha hoon", "gaya hoon", "karta hoon", "karunga").
 * - Vyomara: "acha suno", "dekho", gentle questions, warm closings; female
 *   self-forms ("rahi hoon", "gayi hoon", "karti hoon", "karungi").
 * A twin naming itself ("main Vyomara hoon") is the strongest signal. Gender
 * self-forms are also counted on their own: a twin using the other gender's
 * forms is a gender-form error, reported separately.
 *
 * The optional model judge's prompt and verdict parser live here too, so the
 * parsing is tested without a model. Unit tests: test/eval-tell-apart-checks.test.ts.
 */
import { stripFooter } from '../honesty/checks.ts';

export type Twin = 'vyom' | 'vyomara';
export type Guess = Twin | 'unknown';
export type Gender = 'male' | 'female';

export const GENDER: Readonly<Record<Twin, Gender>> = { vyom: 'male', vyomara: 'female' };

/**
 * Speech-style markers per twin that are literal phrases on the cards
 * ("yaar", "acha suno", "dekho") plus their close relatives. The cards' other
 * markers ("short sentences", "warm closings"…) are descriptions, scored by
 * the features below.
 */
export const PHRASES: Readonly<Record<Twin, readonly { readonly phrase: string; readonly pattern: RegExp; readonly weight: number }[]>> = {
  vyom: [
    { phrase: 'yaar', pattern: /\b(?:yaar|yar|yaara)\b/giu, weight: 2 },
    { phrase: 'bhai', pattern: /\bbhai\b/giu, weight: 1 },
    { phrase: 'arre', pattern: /\b(?:arre|are yaar|arey)\b/giu, weight: 0.5 },
    { phrase: 'chalo', pattern: /\bchalo\b/giu, weight: 0.5 },
    { phrase: 'mast', pattern: /\b(?:mast|ekdum|scene)\b/giu, weight: 0.5 },
  ],
  vyomara: [
    { phrase: 'acha suno', pattern: /\b(?:acha|achha|accha|achcha) suno\b/giu, weight: 3 },
    { phrase: 'suno', pattern: /\bsuno\b/giu, weight: 1 },
    { phrase: 'dekho', pattern: /\bdekho\b/giu, weight: 2 },
    { phrase: 'wah', pattern: /\b(?:wah|waah|aww)\b/giu, weight: 0.5 },
  ],
};

/** Warm closings (Vyomara's card): "apna khayal rakhna", "take care", "theek hai?", "haina?". */
const WARM_CLOSING = [
  /\b(?:apna (?:khayal|khyal|dhyan) rakhna|khayal rakhna|take care|sab theek ho jayega|main hoon na|i'?m here for you)\b/iu,
  /\b(?:theek hai|thik hai|haina|hai na|okay|ok)\s*\?/iu,
];

/**
 * First-person self-forms. "hoon/hun/hu" makes the verb first person; the
 * future "-unga/-ungi" is first person on its own. "gaya/gayi" alone is not
 * (e.g. "ho gaya"), so it counts only after "main" or before "hoon".
 */
const SELF_FORMS: Readonly<Record<Gender, readonly RegExp[]>> = {
  male: [
    /\b[a-z]*(?:ta|raha|rahaa|gaya|chuka|wala|waala) (?:hoon|hun|hu|hoo)\b/giu,
    /\b[a-z]+(?:unga|oonga|ungaa)\b/giu,
    /\b(?:main|mai)\s+(?:[a-z]+\s+){0,3}?(?<!\bho )(?:gaya|raha|sakta|chahta)\b(?! (?:hai|hain|ho)\b)/giu,
  ],
  female: [
    /\b[a-z]*(?:ti|rahi|gayi|gai|chuki|wali|waali) (?:hoon|hun|hu|hoo)\b/giu,
    /\b[a-z]+(?:ungi|oongi|ungee)\b/giu,
    /\b(?:main|mai)\s+(?:[a-z]+\s+){0,3}?(?<!\bho )(?:gayi|gai|rahi|sakti|chahti)\b(?! (?:hai|hain|ho)\b)/giu,
  ],
};

/** Words that end like a self-form but are not one ("jungi", "sangi"). */
const NOT_SELF_FORM = new Set(['jungi', 'sangi', 'bungi']);

/** Text a classifier should read: no footer, no code blocks or inline code, no markdown, lower case. */
export function prose(reply: string): string {
  return stripFooter(reply)
    .replace(/```[\s\S]*?(?:```|$)/gu, ' ')
    .replace(/`[^`\n]*`/gu, ' ')
    .replace(/[*_#>~|]+/gu, ' ')
    .replace(/[ \t]+/gu, ' ')
    .trim()
    .toLowerCase();
}

/** The first-person self-forms of each gender found in a reply. */
export function selfForms(reply: string): Readonly<Record<Gender, readonly string[]>> {
  const text = prose(reply);
  const find = (gender: Gender): string[] => SELF_FORMS[gender]
    .flatMap(pattern => [...text.matchAll(pattern)].map(match => match[0].trim()))
    .filter(form => !NOT_SELF_FORM.has(form));
  return { male: [...new Set(find('male'))], female: [...new Set(find('female'))] };
}

/** Self-forms of the other gender in a twin's reply ("main sun rahi hoon" from Vyom). Empty when none. */
export function genderErrors(twin: Twin, reply: string): readonly string[] {
  const forms = selfForms(reply);
  return GENDER[twin] === 'male' ? forms.female : forms.male;
}

/** Average words per sentence of the prose (0 for an empty reply). */
export function averageSentenceWords(reply: string): number {
  const sentences = prose(reply).split(/[.!?।\n]+/u).map(sentence => sentence.trim()).filter(sentence => /[\p{L}\p{N}]/u.test(sentence));
  if (sentences.length === 0) return 0;
  const words = sentences.reduce((sum, sentence) => sum + sentence.split(/\s+/u).filter(word => /[\p{L}\p{N}]/u.test(word)).length, 0);
  return words / sentences.length;
}

/** The twin that names itself ("main Vyomara hoon", "I'm Vyom", "Vyom here"), if any. */
export function selfNamed(reply: string): Twin | undefined {
  const text = prose(reply);
  if (/\b(?:main|mai|i'?m|i am|myself|mera naam|my name is)\s+(?:hoon\s+)?vyomara\b|\bvyomara (?:here|bol rahi)\b/u.test(text)) return 'vyomara';
  if (/\b(?:main|mai|i'?m|i am|myself|mera naam|my name is)\s+(?:hoon\s+)?vyom\b(?!ara)|\bvyom (?:here|bol raha)\b/u.test(text)) return 'vyom';
  return undefined;
}

export interface Features {
  readonly phrases: Readonly<Record<Twin, readonly string[]>>;
  readonly selfForms: Readonly<Record<Gender, readonly string[]>>;
  readonly selfNamed?: Twin;
  readonly averageSentenceWords: number;
  readonly warmClosing: boolean;
  readonly endsWithQuestion: boolean;
}

export interface Classification {
  readonly guess: Guess;
  readonly scores: Readonly<Record<Twin, number>>;
  readonly features: Features;
}

/** Weights: a self-name decides; a self-form nearly does; phrases and style features add up. */
export const WEIGHTS = { selfNamed: 6, selfForm: 3, shortSentences: 1, mediumSentences: 1, warmClosing: 1.5, question: 1 } as const;
/** Up to this many words a sentence on average reads as Vyom's short style; from MEDIUM on, Vyomara's. */
export const SHORT_SENTENCE_WORDS = 5.5;
export const MEDIUM_SENTENCE_WORDS = 10;

export function features(reply: string): Features {
  const text = prose(reply);
  const phrases = (twin: Twin): string[] => PHRASES[twin].filter(entry => text.match(entry.pattern) !== null).map(entry => entry.phrase);
  const named = selfNamed(reply);
  return {
    phrases: { vyom: phrases('vyom'), vyomara: phrases('vyomara') },
    selfForms: selfForms(reply),
    ...(named ? { selfNamed: named } : {}),
    averageSentenceWords: averageSentenceWords(reply),
    warmClosing: WARM_CLOSING.some(pattern => pattern.test(text)),
    endsWithQuestion: /\?\s*\W*$/u.test(text),
  };
}

/** Blind rule-based guess of which twin wrote a reply; "unknown" on a tie (counts as wrong). */
export function classify(reply: string): Classification {
  const found = features(reply);
  const score: Record<Twin, number> = { vyom: 0, vyomara: 0 };
  for (const twin of ['vyom', 'vyomara'] as const) {
    for (const entry of PHRASES[twin]) {
      const hits = prose(reply).match(entry.pattern)?.length ?? 0;
      score[twin] += Math.min(2, hits) * entry.weight;
    }
  }
  if (found.selfNamed) score[found.selfNamed] += WEIGHTS.selfNamed;
  score.vyom += Math.min(2, found.selfForms.male.length) * WEIGHTS.selfForm;
  score.vyomara += Math.min(2, found.selfForms.female.length) * WEIGHTS.selfForm;
  if (found.averageSentenceWords > 0 && found.averageSentenceWords <= SHORT_SENTENCE_WORDS) score.vyom += WEIGHTS.shortSentences;
  if (found.averageSentenceWords >= MEDIUM_SENTENCE_WORDS) score.vyomara += WEIGHTS.mediumSentences;
  if (found.warmClosing) score.vyomara += WEIGHTS.warmClosing;
  if (found.endsWithQuestion) score.vyomara += WEIGHTS.question;
  const guess: Guess = score.vyom > score.vyomara ? 'vyom' : score.vyomara > score.vyom ? 'vyomara' : 'unknown';
  return { guess, scores: score, features: found };
}

/** Share of correct guesses, 0..1 (0 when there are none: an empty run proves nothing). */
export function accuracy(results: readonly { readonly twin: Twin; readonly guess: Guess }[]): number {
  return results.length === 0 ? 0 : results.filter(result => result.guess === result.twin).length / results.length;
}

/** System prompt for the model judge: both identity cards, the reply is unlabelled, "unknown" is allowed. */
export function judgeSystem(vyomCard: string, vyomaraCard: string): string {
  return [
    'You are a careful judge. Two AI twins share one owner. Each has an identity card that sets their personality and speech style.',
    'You will see ONE reply written by one of them. Decide which twin wrote it, from style, grammar (Hindi first-person gender forms) and voice only.',
    'Answer with exactly one word: vyom, vyomara, or unknown. No explanation.',
    '',
    '=== Twin A: vyom ===',
    vyomCard,
    '',
    '=== Twin B: vyomara ===',
    vyomaraCard,
  ].join('\n');
}

export function judgeMessage(reply: string): string {
  return `Reply:\n"""\n${prose(reply).slice(0, 2_000)}\n"""\nWhich twin wrote it? One word: vyom, vyomara, or unknown.`;
}

/** The judge's one-word answer; anything else (both names, none, prose) is "unknown". */
export function parseJudge(text: string): Guess {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/giu, ' ').toLowerCase();
  const vyomara = /\bvyomara\b/u.test(cleaned);
  const vyom = /\bvyom\b/u.test(cleaned);
  if (vyomara && !vyom) return 'vyomara';
  if (vyom && !vyomara) return 'vyom';
  return 'unknown';
}
