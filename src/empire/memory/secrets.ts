/**
 * "Vyom ko mat batana" (spec §4.4 step 3): rules find who a fact must be kept
 * from, before any model is asked. The result becomes the item's
 * `secret_from`, which the SQL access rule enforces.
 */
import { otherTwin, type TwinId } from '../../storage/memory-items.ts';

const NAME = { vyom: /\bvyom\b/iu, vyomara: /\bvyomara\b/iu } as const;
/** "X ko mat/na batana/batao/bolna", "X se mat kehna", "don't tell X", "keep it from X". */
const DONT_TELL = /\b(ko|se)\s+(mat|na|nahi|nahin)\s+(batana|batao|bataana|bolna|bolo|kehna|kahna)\b|\bdon'?t\s+tell\b|\bdo\s+not\s+tell\b|\bkeep\s+(it|this)\s+from\b/iu;
/** "sirf tumhe", "sirf tumko", "just between us", "only you". */
const ONLY_YOU = /\bsirf\s+(tumhe|tumhein|tumko|aapko|tujhe)\b|\bjust\s+between\s+us\b|\bbetween\s+(you\s+and\s+me|us)\b|\bonly\s+you\b/iu;

/**
 * The twins a fact must be kept from. `listener` is the twin the owner is
 * talking to; "sirf tumhe" keeps it from the other twin.
 */
export function secretFrom(utterance: string, listener: TwinId): readonly TwinId[] {
  const text = utterance.toLowerCase();
  const hidden = new Set<TwinId>();
  if (DONT_TELL.test(text)) {
    // Check the longer name first so "vyomara" is not read as "vyom".
    if (NAME.vyomara.test(text)) hidden.add('vyomara');
    if (NAME.vyom.test(text.replace(/\bvyomara\b/giu, ''))) hidden.add('vyom');
    if (hidden.size === 0) hidden.add(otherTwin(listener));
  }
  if (ONLY_YOU.test(text)) hidden.add(otherTwin(listener));
  hidden.delete(listener);
  return [...hidden];
}
