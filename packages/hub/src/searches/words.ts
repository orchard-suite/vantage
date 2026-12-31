/**
 * A search's words as they are counted (VAN-3127): case and order fold, so
 * `Refund policy` and `policy refund` are one line; a pattern stands as
 * written, since its case and order say what it matches.
 */

/** The most of one search that is kept. */
export const WORDS_MAX = 200;

const clean = (query: string): string => query.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim();

/** The words as they were typed, on one line, cut to what is kept. */
export const saidWords = (query: string): string => [...clean(query)].slice(0, WORDS_MAX).join('');

/** The words as they are counted, or nothing when there are none. */
export function foldWords(query: string, pattern = false): string {
  const said = saidWords(query);
  return pattern ? said : [...new Set(said.toLowerCase().split(' '))].sort().join(' ');
}
