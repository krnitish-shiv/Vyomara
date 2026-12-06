/** Devanagari → Roman letters, for name matching and for voices that cannot read Hindi script. */
const DEVANAGARI_CONSONANTS: Readonly<Record<string, string>> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ट': 't', 'ठ': 'th',
  'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph',
  'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};
const DEVANAGARI_VOWELS: Readonly<Record<string, string>> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ii', 'उ': 'u', 'ऊ': 'uu', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o',
};
const DEVANAGARI_SIGNS: Readonly<Record<string, string>> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ii', 'ु': 'u', 'ू': 'uu', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o',
  'ं': 'n', 'ँ': 'n', '्': '', '़': '',
};

/** Rough Devanagari → Latin transliteration, enough to compare "व्योमारा" with "vyomara". */
export function romanize(text: string): string {
  const characters = [...text.normalize('NFD')];
  let output = '';
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index]!;
    const consonant = DEVANAGARI_CONSONANTS[character];
    if (consonant !== undefined) {
      let next = characters[index + 1];
      if (next === '़') next = characters[index + 2];
      // Inherent "a" unless a vowel sign or virama follows.
      output += consonant + (next !== undefined && next in DEVANAGARI_SIGNS && next !== 'ं' && next !== 'ँ' ? '' : 'a');
      continue;
    }
    output += DEVANAGARI_VOWELS[character] ?? DEVANAGARI_SIGNS[character] ?? character;
  }
  return output;
}

/**
 * Devanagari words in Roman letters an English voice can read aloud:
 * "ठीक है, खोल दिया" → "theek hai, khol diya". Latin text is left alone.
 */
export function romanForSpeech(text: string): string {
  // Words only: the danda (।, ॥) is punctuation and becomes a full stop below.
  return text.replace(/[\u0900-\u0963\u0966-\u097F]+/gu, word => {
    let roman = romanize(word)
      .replace(/ii/gu, 'ee')
      .replace(/uu/gu, 'oo');
    // Hindi drops the inherent "a" after a final consonant: खोल is "khol", not "khola".
    const last = word.at(-1) ?? '';
    if (/[\u0915-\u0939\u0958-\u095F]/u.test(last) && roman.length > 2 && roman.endsWith('a')) roman = roman.slice(0, -1);
    // A final long "aa" reads better as "a" to an English voice: "diya", "kya".
    return roman.replace(/aa$/u, 'a');
  }).replace(/[।॥]/gu, '.');
}
