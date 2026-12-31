/**
 * Words a text uses without marking them: a glossary's names, a person's
 * full name, and what is shaped like an acronym. A name matches by its
 * exact letters alone, as a whole word, so ordinary words are never taken
 * for it. The link index reads a page through this as it is saved, and the
 * viewer links the page through it, so both see the same words.
 */

/** One word found: as it is written, and where it starts. */
export interface WordHit {
  readonly word: string;
  readonly at: number;
}

const TOKEN = /[\p{L}\p{N}]+/gu;
const BESIDE = /[\p{L}\p{N}_]/u;
/** What joins a word to a longer one: a path, an address, a dashed or dotted run. */
const JOINED_BEFORE = /[\p{L}\p{N}_][-./]$|[/#@\\]$/u;
const JOINED_AFTER = /^(?:[-/@\\][\p{L}\p{N}_]|\.[\p{L}\p{N}_])/u;

const whole = (text: string, from: number, to: number): boolean =>
  !(from > 0 && BESIDE.test(text[from - 1]!)) && !(to < text.length && BESIDE.test(text[to]!)) && !JOINED_BEFORE.test(text.slice(Math.max(0, from - 2), from)) && !JOINED_AFTER.test(text.slice(to, to + 2));

/** Reads texts for a list of words: each place one stands, in order, the longest where two start together. */
export function wordFinder(words: Iterable<string>): (text: string) => WordHit[] {
  const byFirst = new Map<string, { readonly word: string; readonly lead: number }[]>();
  for (const raw of new Set(words)) {
    const word = raw.trim().replace(/\s+/g, ' ');
    const first = word.length > 1 ? /[\p{L}\p{N}]+/u.exec(word) : null;
    if (!first) continue;
    byFirst.set(first[0], [...(byFirst.get(first[0]) ?? []), { word, lead: first.index }]);
  }
  for (const list of byFirst.values()) list.sort((a, b) => b.word.length - a.word.length);
  return (raw) => {
    if (!byFirst.size) return [];
    // A line break inside a name reads as the space it is drawn as, and every place stays where it was.
    const text = raw.replace(/\s/g, ' ');
    const out: WordHit[] = [];
    let past = 0;
    for (const t of text.matchAll(TOKEN)) {
      if (t.index < past) continue;
      const hit = byFirst.get(t[0])?.find((w) => t.index >= w.lead + past && text.startsWith(w.word, t.index - w.lead) && whole(text, t.index - w.lead, t.index - w.lead + w.word.length));
      if (!hit) continue;
      const at = t.index - hit.lead;
      out.push({ word: hit.word, at });
      past = at + hit.word.length;
    }
    return out;
  };
}

const ACRONYM = /[A-Z][A-Z0-9]{1,5}(?=s?(?![\p{L}\p{N}_]))/gu;
const ROMAN = /^[IVX]+$/;

/**
 * What a text uses that is shaped like an acronym, each once: two to six
 * capitals and digits, two of them letters. A word the same text also
 * writes in lower case is shouted, not an acronym, and a Roman numeral is
 * a number.
 */
export function acronymsIn(text: string): string[] {
  const out = new Set<string>();
  let lower: Set<string> | undefined;
  for (const m of text.matchAll(ACRONYM)) {
    const word = m[0];
    if (out.has(word) || (word.match(/[A-Z]/g)?.length ?? 0) < 2 || ROMAN.test(word)) continue;
    const end = m.index + word.length + (text[m.index + word.length] === 's' ? 1 : 0);
    if (!whole(text, m.index, end)) continue;
    lower ??= new Set(text.match(/(?<![\p{L}\p{N}_])\p{Ll}+(?![\p{L}\p{N}_])/gu));
    if (!lower.has(word.toLowerCase())) out.add(word);
  }
  return [...out];
}
