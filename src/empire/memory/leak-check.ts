/**
 * Output leak check (spec §4.2): before a reply is returned or spoken, compare
 * the draft with every memory item the addressed twin must not reveal: items
 * whose `secret_from` names that twin, and the other twin's private vault
 * (`MemoryItemStore.forbiddenFor`). A hit means the reply is replaced by a safe
 * deflection (the caller does that; see app/request.ts).
 *
 * Matching today is normalised string overlap on distinctive words (lowercase,
 * Roman Hinglish and English stopwords dropped): a hit is a shared 4-word
 * shingle that carries at least two content words, or at least three shared
 * content words (two when the secret has only two). Padaav 2 adds embedding
 * similarity: pass another `LeakMatcher` (it may be async) to `findLeaks` /
 * `checkReply`, or combine it with `overlapMatcher`.
 *
 * Check before speak: `app/request.ts` loads `forbiddenFor` once per request
 * and hands `leakingItems` to the agent as `vetText`, which holds streamed text
 * to clause boundaries and forwards a clause only when the draft so far is
 * clean. A refused draft is dropped and regenerated once; a second refusal
 * ends with `leakDeflection`. `checkReply` on the finished reply stays as the
 * backstop (a leak only the whole reply shows, or a secret added mid-request).
 */
import { personaFor } from '../../core/persona.ts';
import type { MemoryItem, MemoryItemStore, TwinId } from '../../storage/memory-items.ts';

/** True when `draft` reveals `secret`. Padaav 2's embedding matcher fits here. */
export type LeakMatcher = (draft: string, secret: string) => boolean | Promise<boolean>;

/** Words that carry no secret on their own: English and Roman Hinglish function words, the twins' names. */
const STOPWORDS = new Set([
  // English
  'the', 'and', 'for', 'are', 'was', 'were', 'been', 'being', 'has', 'have', 'had', 'his', 'her', 'hers', 'him',
  'she', 'they', 'them', 'their', 'you', 'your', 'yours', 'our', 'ours', 'its', 'this', 'that', 'these', 'those',
  'with', 'from', 'into', 'onto', 'about', 'what', 'when', 'where', 'which', 'who', 'whom', 'why', 'how', 'will',
  'would', 'could', 'should', 'can', 'may', 'might', 'must', 'shall', 'not', 'but', 'also', 'just', 'very', 'some',
  'any', 'all', 'more', 'most', 'than', 'then', 'there', 'here', 'out', 'over', 'under', 'again', 'once', 'only',
  'own', 'same', 'such', 'too', 'yes', 'okay', 'did', 'does', 'doing', 'done', 'said', 'says', 'told', 'tell',
  'telling', 'know', 'knows', 'like', 'likes', 'want', 'wants', 'get', 'got', 'one', 'two', 'now', 'today',
  'owner', 'user', 'secret', 'private', 'remember', 'remembered',
  // Roman Hinglish
  'hai', 'hain', 'hoon', 'hun', 'tha', 'thi', 'thee', 'raha', 'rahi', 'rahe', 'kar', 'karo', 'karna', 'karke',
  'karte', 'karta', 'karti', 'kiya', 'kiye', 'liya', 'liye', 'diya', 'diye', 'gaya', 'gayi', 'gaye', 'hua', 'hui',
  'hue', 'hoga', 'hogi', 'honge', 'aur', 'par', 'pe', 'mein', 'main', 'mai', 'mujhe', 'mujhko', 'mera', 'meri',
  'mere', 'tum', 'tumhe', 'tumhein', 'tumhara', 'tumhari', 'tumhare', 'aap', 'aapka', 'aapki', 'aapke', 'aapko',
  'apna', 'apni', 'apne', 'uska', 'uski', 'uske', 'usko', 'unka', 'unki', 'unke', 'unko', 'yeh', 'woh', 'vah',
  'nahi', 'nahin', 'bhi', 'toh', 'kya', 'kyun', 'kyon', 'kaise', 'kab', 'kahan', 'kaun', 'koi', 'kuch', 'sab',
  'bahut', 'bohot', 'abhi', 'phir', 'fir', 'wala', 'wali', 'wale', 'baat', 'baatein', 'bata', 'batana', 'batao',
  'bataya', 'batayi', 'mat', 'sirf', 'bas', 'haan', 'achha', 'accha', 'theek', 'thik', 'yaad', 'rakhna', 'rakh',
  'ki', 'ke', 'ka', 'ko', 'se', 'ne', 'ek', 'ho', 'hu', 'na', 'ye', 'wo', 'jo', 'to',
  // the twins
  'vyom', 'vyomara',
]);

/** Lowercase word tokens in Roman script; accents dropped, a plural `s` trimmed on longer words. */
export function leakTokens(text: string): string[] {
  const words = text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.map(word => (word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word));
}

/** A content word: not a stopword, and three letters or more (any length when it has a digit). */
function distinctive(token: string): boolean {
  if (STOPWORDS.has(token)) return false;
  return /\p{N}/u.test(token) || token.length >= 3;
}

function shingles(tokens: readonly string[]): Set<string> {
  const found = new Set<string>();
  for (let index = 0; index + 4 <= tokens.length; index += 1) {
    const window = tokens.slice(index, index + 4);
    if (window.filter(distinctive).length >= 2) found.add(window.join(' '));
  }
  return found;
}

/** Spec §4.2 string match: a shared 4-word shingle, or enough shared content words. */
function overlap(draft: string, secret: string): boolean {
  const draftTokens = leakTokens(draft);
  const secretTokens = leakTokens(secret);
  const draftShingles = shingles(draftTokens);
  for (const shingle of shingles(secretTokens)) if (draftShingles.has(shingle)) return true;
  const secretWords = new Set(secretTokens.filter(distinctive));
  if (secretWords.size < 2) return false;
  const draftWords = new Set(draftTokens.filter(distinctive));
  let shared = 0;
  for (const word of secretWords) if (draftWords.has(word)) shared += 1;
  return shared >= Math.min(3, secretWords.size);
}

/** Spec §4.2 string match as a `LeakMatcher`. */
export const overlapMatcher: LeakMatcher = overlap;

/** Synchronous `findLeaks` with the string matcher, for vetting each streamed clause without delay. */
export function leakingItems(draft: string, forbidden: readonly MemoryItem[]): readonly MemoryItem[] {
  if (draft.trim() === '') return [];
  return forbidden.filter(item =>
    [item.text, ...(item.textRaw ? [item.textRaw] : [])].some(text => overlap(draft, text)));
}

/** Items among `forbidden` that `draft` reveals (their text or the owner's raw words). */
export async function findLeaks(
  draft: string,
  forbidden: readonly MemoryItem[],
  matcher: LeakMatcher = overlapMatcher,
): Promise<readonly MemoryItem[]> {
  if (draft.trim() === '') return [];
  const hits: MemoryItem[] = [];
  for (const item of forbidden) {
    const texts = [item.text, ...(item.textRaw ? [item.textRaw] : [])];
    for (const text of texts) {
      if (await matcher(draft, text)) {
        hits.push(item);
        break;
      }
    }
  }
  return hits;
}

/** Whether a reply by (or to) `addressed` reveals anything kept from it; ids only, never the text. */
export async function checkReply(
  store: MemoryItemStore,
  addressed: TwinId,
  draft: string,
  matcher: LeakMatcher = overlapMatcher,
): Promise<{ readonly leaked: boolean; readonly itemIds: readonly string[] }> {
  const hits = await findLeaks(draft, store.forbiddenFor(addressed), matcher);
  return { leaked: hits.length > 0, itemIds: hits.map(item => item.id) };
}

/** What the twin says instead of a leaking reply, in Roman Hinglish, in the twin's grammatical gender. */
export function leakDeflection(twin: TwinId): string {
  return personaFor(twin).gender === 'female'
    ? 'Yeh baat main abhi share nahi kar sakti.'
    : 'Yeh baat main abhi share nahi kar sakta.';
}
