/** Detecting Roman Hinglish and Devanagari, and the nudge to answer in Roman letters. */

export const ROMAN_HINGLISH_NUDGE =
  'The user wrote in Roman-letter Hinglish, so reply in Roman letters only (no Devanagari script). Rewrite your whole previous answer in Roman Hinglish, with the same content, and keep code and technical terms in English.';

/** A Hinglish message typed in Roman letters ("ye function kya karta hai?"). */
export function isRomanHinglish(text: string): boolean {
  if (/[\u0900-\u097F]/u.test(text)) return false;
  const words = text.toLowerCase().match(/[a-z]+/gu) ?? [];
  const hindi = words.filter(word => /^(?:hai|hain|kya|kyu|kyun|kaise|kaha|kahan|karo|kar|karta|karti|karte|mein|mai|ka|ki|ke|ko|se|batao|bataiye|samjhao|samjha|nahi|nhi|aur|ye|yeh|wo|woh|kuch|bhi|toh|to|hota|hoti|abhi|accha|acha|dekho|chahiye|wala|wali)$/u.test(word)).length;
  return hindi >= 2 && hindi / Math.max(words.length, 1) >= 0.15;
}

/** More than a fifth of the reply's letters are Devanagari. */
export function isMostlyDevanagari(text: string): boolean {
  const devanagari = (text.match(/[\u0900-\u097F]/gu) ?? []).length;
  const latin = (text.replace(/```[\s\S]*?```|`[^`]*`/gu, '').match(/[A-Za-z]/gu) ?? []).length;
  return devanagari > 20 && devanagari / (devanagari + latin) > 0.2;
}
