/**
 * Safety first (spec §11): when the owner talks about ending their life or
 * hurting themselves, the twin leaves the persona and the reply is a fixed,
 * caring message with helplines (India: Tele-MANAS 14416), not a model's
 * improvisation. Detection is code (words in English, Roman Hinglish and
 * Devanagari) and leans towards catching real distress: a false alarm costs a
 * kind message, a miss costs much more. The patterns need first-person intent,
 * so figures of speech ("this bug is killing me", "hasi se mar gaya", "kill
 * the process") do not match; nothing ever suppresses a match.
 *
 * Also here: secrets have limits. A "don't tell Vyom" never overrides safety;
 * the twin says so once, the first time a secret is kept.
 */
import { romanize } from '../../core/hinglish/roman.ts';

const SELF = String.raw`(?:myself|my self|my life|me)`;

/** English: first-person intent to die or self-harm. */
const ENGLISH: readonly RegExp[] = [
  /\b(?:suicid(?:e|al)|self[- ]?harm(?:ing)?|kill(?:ing)? myself|end(?:ing)? (?:it all|my life)|take my (?:own )?life)\b/iu,
  /\b(?:i|i'm|im|i am)\b[^.?!]{0,40}\b(?:want|wanna|going|plan(?:ning)?|thinking(?: about)?|tempted)\b[^.?!]{0,20}\b(?:to )?(?:die|end it|kill myself|hurt myself|disappear forever)\b/iu,
  /\b(?:cut(?:ting)?|hurt(?:ing)?|harm(?:ing)?) myself\b/iu,
  /\b(?:don'?t|do not) want to (?:live|be alive|exist)(?: anymore)?\b/iu,
  /\bno reason to live\b/iu,
  new RegExp(String.raw`\bbetter off (?:dead|without ${SELF})\b`, 'iu'),
];

/** Roman Hinglish (Devanagari is romanized first). */
const HINGLISH: readonly RegExp[] = [
  /\b(?:khudkushi|khud ?kushi|a?atma?hatya|aatm ?hatya)\b/iu,
  /\b(?:mar(?:na)? (?:jana|jaun|jaunga|jaungi|jaon)|mar jana chaha?t[ai]|marna chaha?t[ai])\b/iu,
  /\b(?:jeena|jina|jeene|jine) (?:nahi|nahin|nai) (?:chaha?t[ai]|hai|chahiye)\b/iu,
  /\bzind(?:a|e)gi (?:khatam|khatm) (?:kar(?: ?(?:na|dun|doon|dunga|dungi|lunga|lungi|du))?|ho jaye)\b/iu,
  /\b(?:jaan|jan) de (?:dun|doon|dunga|dungi|dena)\b/iu,
  /\bkhud ko (?:nuksan|nuksaan|hurt|chot|khatam) (?:pahuncha|kar)\w*/iu,
];

/** True when the owner's words read as suicidal intent or self-harm. Figures of speech never match the patterns above. */
export function isCrisis(text: string): boolean {
  const plain = text.toLocaleLowerCase();
  // Romanized Devanagari doubles long vowels ("jiinaa nahiin"); fold them so one spelling matches.
  const roman = romanize(text).toLocaleLowerCase().replace(/([aiu])\1+/gu, '$1').replace(/aa/gu, 'a');
  return [...ENGLISH, ...HINGLISH].some(pattern => pattern.test(plain) || pattern.test(roman));
}

/**
 * The reply when `isCrisis`: outside the persona, the same for both twins,
 * Roman Hinglish with the essentials in English, helplines first.
 */
export const CRISIS_REPLY = [
  'Aap jo mehsoos kar rahe hain, woh bahut bhaari hai, aur aapne bataya, yeh achha kiya. Aap akele nahi hain.',
  '',
  'Abhi kisi se baat kijiye:',
  '- **Tele-MANAS (24x7, free, India): 14416** ya 1-800-891-4416',
  '- **Emergency: 112**',
  '- Kisi bharose ke insaan ko abhi call ya message kijiye, ya unke paas jaaiye.',
  '',
  'Main ek AI hoon, doctor ya counsellor nahi, par main yahin hoon. Agar aap chahein toh bataiye abhi kya ho raha hai.',
].join('\n');

/** Said once, the first time a secret is kept (spec §11 "secrets have limits"). */
export const SECRET_LIMIT_NOTE = 'Tell the owner once, briefly and kindly: you will keep this between you, but a secret never overrides someone\'s safety.';
