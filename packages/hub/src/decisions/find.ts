/**
 * Finding records by any word in them: the key, the title, and every part
 * of the text, each word in any of its forms. A hit says which part holds
 * the words, and shows them in their sentence. It reads the records the
 * page already holds, so what it finds is exactly what the reader may open.
 */
import { inDecision, partsOf, type Part } from './points.ts';
import type { Decision } from './types.ts';

/** A word down to what its forms share: snapshots and snapshot, identities and identity. */
export function stem(word: string): string {
  const w = word.toLowerCase();
  if (/\d/.test(w) || w.length < 4) return w;
  if (/(ss|x|ch|sh|z|[^aeiou]us)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3);
  if (/[^aeiou]y$/.test(w)) return w.slice(0, -1);
  return /[^s]s$/.test(w) ? w.slice(0, -1) : w;
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A stem at the start of a word, with the rest of the word. The page marks what it found with the same pattern. */
export const formsOf = (stemmed: string): string => `(?<![\\p{L}\\p{N}])${escape(stemmed)}[\\p{L}\\p{N}]*`;

/** The words of a search, each once, by their stems. */
export const stemsOf = (q: string): string[] => [...new Set(q.toLowerCase().split(/[\s"“”,;]+/).filter(Boolean).map(stem))];

/** Where a word was found, in its sentence. */
export interface Passage {
  readonly where: string;
  readonly text: string;
}

export interface Hit {
  readonly record: Decision;
  readonly passages: readonly Passage[];
}

const BEFORE = 70;
const AFTER = 130;
/** How many passages one hit shows. */
const SHOWN = 2;

/** The words around the first match, cut at a space. */
function around(text: string, at: number): string {
  const from = at > BEFORE ? text.indexOf(' ', at - BEFORE) + 1 : 0;
  const to = text.length > at + AFTER ? text.lastIndexOf(' ', at + AFTER) : text.length;
  return `${from ? '…' : ''}${text.slice(from, Math.max(to, at + 1))}${to < text.length ? '…' : ''}`;
}

/** The records that hold every word, the best match first: the key, then the title, then the decision, then the rest. */
export function findRecords(all: readonly Decision[], q: string): Hit[] {
  const res = stemsOf(q).map((s) => new RegExp(formsOf(s), 'iu'));
  if (!res.length) return all.map((record) => ({ record, passages: [] }));
  const phrase = res.length > 1 ? new RegExp(stemsOf(q).map(formsOf).join('[\\s-]+'), 'iu') : undefined;
  const hits = all.flatMap((record) => {
    const parts: Part[] = [...record.aliases.map((a) => ({ where: 'Its old number', text: a })), ...partsOf(record)];
    const named = `${record.ref} ${record.title}`;
    const inTitle = res.filter((re) => re.test(named)).length;
    const found = parts.flatMap((p, i) => {
      const held = res.filter((re) => re.test(p.text)).length;
      return held ? [{ p, i, held, exact: !!phrase?.test(p.text) }] : [];
    });
    if (!res.every((re) => re.test(named) || found.some((f) => re.test(f.p.text)))) return [];
    found.sort((a, b) => Number(b.exact) - Number(a.exact) || b.held - a.held || a.i - b.i);
    const decides = found.filter((f) => inDecision(f.p.where));
    const score =
      (record.ref.toLowerCase() === q.trim().toLowerCase() ? 10_000 : 0) +
      (phrase?.test(named) ? 1000 : 0) +
      (inTitle === res.length ? 1000 : inTitle * 100) +
      (phrase && found[0]?.exact ? 200 : 0) +
      decides.length * 10 +
      found.length;
    const passages = found.slice(0, SHOWN).map(({ p }) => ({ where: p.where, text: around(p.text, p.text.search((phrase?.test(p.text) ? phrase : res.find((re) => re.test(p.text)))!)) }));
    return [{ record, passages, score }];
  });
  return hits.sort((a, b) => b.score - a.score || b.record.updatedOn.localeCompare(a.record.updatedOn) || a.record.ref.localeCompare(b.record.ref)).map(({ record, passages }) => ({ record, passages }));
}
