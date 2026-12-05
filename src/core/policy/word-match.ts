import { normalizeVi } from './normalize';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True when `term` occurs in already-normalized `text` as a whole word (diacritics- and case-insensitive). */
export function containsWord(normalizedText: string, term: string): boolean {
  return new RegExp(`(?<![a-z0-9])${escapeRe(normalizeVi(term))}(?![a-z0-9])`).test(normalizedText);
}
