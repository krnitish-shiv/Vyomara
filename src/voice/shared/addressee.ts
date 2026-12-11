/**
 * Who is being spoken to (spec §8): "Vyomara, kaise ho?", "Vyom bhai, test
 * chala do", "hey Vyom", "व्योमारा, सुनो", or "acha, Vyomara?" address that
 * twin. A name that is only talked about ("Vyom ko mat batana", "Vyomara
 * kaisi hai", "Vyom's code") addresses nobody, and the active twin answers.
 *
 * This is the door, not a route: it never changes what is done, only which
 * of the two twins answers. Name matching reuses the fuzzy wake matcher, so
 * misheard spellings and Devanagari work the same as for the wake phrase.
 * It lives in voice/shared so the renderer can light the called twin at
 * once (door feedback, code-organisation §5.3); empire/door re-exports it.
 */
import { romanize } from '../../core/hinglish/roman.ts';
import type { PersonaId } from '../../core/persona.ts';
import { matchWakePhrase, speechWords, twinNamedBy } from './wake.ts';

type TwinId = PersonaId;

/** Words people say before calling someone ("suno Vyomara", "acha Vyom"). */
const CALL_WORDS = new Set(['suno', 'sun', 'sunna', 'sunao', 'acha', 'achha', 'accha', 'yaar', 'yar', 'arre', 'arrey', 'o', 'please', 'dear', 'सुनो', 'अच्छा', 'यार', 'अरे']);

/** Honorifics after a name in a call ("Vyom bhai", "Vyomara ji"). */
const HONORIFICS = new Set(['bhai', 'bhaiya', 'ji', 'yaar', 'didi', 'dost', 'sir', 'madam', 'dear', 'jaan']);

/**
 * After the name, these make it a mention, not a call: a postposition
 * ("ko", "ka", "se", "ne", "mein"), a conjunction ("aur", "bhi"), English
 * third person ("is", "was", "says"), or a third-person predicate ("kaisi
 * hai", "kya kar raha hai", "kahan hai"). Second person ("kaise ho", "kya
 * kar rahe ho") stays a call. Tested on Roman letters (Devanagari romanized).
 */
const MENTION_AFTER = /^(?:(?:ko|ka|ki|ke|se|ne|mein|men|par|pe|tak|wala|wali|wale|jaisa|jaisi|jaise|aur|bhi|and|or|is|was|has|had|will|would|says|said|thinks|knows|likes|wants|hai|hain|tha|thi|the|hoga|hogi)\b|(?:kya|kaisa|kaisi|kaise|kahan|kidhar|kab|kyun|kyon|kitna|kitni)(?: \S+){0,2} (?:hai|hain|tha|thi|the|hoga|hogi)\b|(?:\S+ ){0,2}(?:raha|rahi) (?:hai|tha|thi|hoga|hogi)\b)/u;

/** Roman, lower-case words with doubled vowels folded ("कैसी है" → "kaisi hai"). */
function romanWords(text: string): string {
  return speechWords(text).map(word => romanize(word).toLocaleLowerCase().replace(/([aiu])\1+/gu, '$1')).join(' ');
}

/** The twin called at the start of `text`, with the rest of the text and whether a comma/colon/dash set the name apart. */
function leadingCall(text: string): { readonly twin: TwinId; readonly rest: string; readonly setApart: boolean } | undefined {
  const match = matchWakePhrase(text);
  if (!match) return undefined;
  const trimmed = text.trim();
  const at = match.command === '' ? trimmed.length : trimmed.lastIndexOf(match.command);
  const before = at < 0 ? trimmed : trimmed.slice(0, at);
  // Typed text names a twin in one word; the wake matcher also joins words
  // for misheard speech ("Vahya Amar"), which in text would hear "what are" as a name.
  if (!speechWords(before).some(word => twinNamedBy(word) === match.twin)) return undefined;
  return { twin: match.twin, rest: match.command, setApart: /[,:;!—–-]\s*$/u.test(before) };
}

function addressedAtStart(text: string): TwinId | undefined {
  let call = leadingCall(text);
  if (!call) {
    // "suno Vyomara, …": one call word, then the name.
    const words = text.trim().split(/\s+/u);
    const first = speechWords(words[0] ?? '')[0];
    if (first === undefined || !CALL_WORDS.has(first) || words.length < 2) return undefined;
    call = leadingCall(words.slice(1).join(' ').replace(/^[\s,.;:!?।-]+/u, ''));
    if (!call) return undefined;
  }
  if (call.setApart || call.rest === '') return call.twin;
  const rest = romanWords(call.rest).split(' ');
  // "Vyom bhai, …" is a call; "Vyom bhai ko batao" is still a mention.
  const afterHonorific = HONORIFICS.has(rest[0] ?? '') ? rest.slice(1) : rest;
  return MENTION_AFTER.test(afterHonorific.join(' ')) ? undefined : call.twin;
}

/** "…, Vyomara?" or "…, Vyom bhai": the name closes the sentence after a comma. */
function addressedAtEnd(text: string): TwinId | undefined {
  const match = /[,،]\s*((?:hey|oye|o|arre)\s+)?([^\s,]+(?:\s+[^\s,]+)?)\s*[?!.।]*\s*$/iu.exec(text.trim());
  const tail = match?.[2];
  if (!tail) return undefined;
  const [name = '', ...after] = tail.split(/\s+/u);
  const twin = twinNamedBy(name);
  const rest = romanWords(after.join(' '));
  return twin !== undefined && (rest === '' || HONORIFICS.has(rest)) ? twin : undefined;
}

/** After a name, asking to talk to that twin ("Vyomara se baat karni hai", "Vyom ko bulao"). */
const ASK_FOR_AFTER = /^(?:se (?:baat|bat) (?:karni|karna|karo|karao|karwao|karvao|karunga|karungi|kara|karwa|karva)\b|ko (?:bulao|bulana|bula do|bulado|bulaiye)\b)/u;

/** Before a name, asking to talk to that twin ("talk to Vyomara", "let me speak with Vyom"). */
const ASK_FOR_BEFORE = /\b(?:talk|speak|chat) (?:to|with)$/u;

/**
 * "mujhe Vyomara se baat karni hai", "Vyom ko bulao", "talk to Vyomara": the
 * owner asks for that twin, so that twin answers, wherever the name sits.
 */
function askedFor(text: string): TwinId | undefined {
  const words = text.trim().split(/\s+/u);
  for (const [index, word] of words.entries()) {
    const name = speechWords(word)[0];
    const twin = name === undefined ? undefined : twinNamedBy(name);
    if (twin === undefined) continue;
    if (ASK_FOR_AFTER.test(romanWords(words.slice(index + 1, index + 4).join(' ')))) return twin;
    if (ASK_FOR_BEFORE.test(romanWords(words.slice(Math.max(0, index - 2), index).join(' ')))) return twin;
  }
  return undefined;
}

/**
 * The twin this message is addressed to, or undefined when no twin is called
 * by name (a mention like "Vyom ko mat batana" is not a call). Pure.
 */
export function addressee(text: string): TwinId | undefined {
  if (text.trim() === '') return undefined;
  return addressedAtStart(text) ?? addressedAtEnd(text) ?? askedFor(text);
}
