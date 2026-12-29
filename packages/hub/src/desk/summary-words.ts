/**
 * How the hub holds Sprout to an item's facts: every number in a summary is
 * one the facts hold, and other work is named by its number in the facts,
 * which the page draws as a link by its title. A summary that breaks either
 * is written again, and never shown.
 */
import { wordFaults } from '../tracking/explain-words.ts';
import type { Said, SummaryText } from './summary-shape.ts';

/** The most words each part holds, and the most in a sentence. A name counts as one word. */
export const LEAD_WORDS = 28;
export const SAY_WORDS = 40;
export const LINE_WORDS = 20;

/** Something the facts name, by its number there: the first is [1]. */
export interface Named {
  readonly title: string;
  readonly url: string;
}

export interface Written {
  readonly lead: string;
  readonly stands: string;
  readonly way: string;
}

const NAME = /\[(\d+)\]/g;
const COUNTS = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const COUNT = new RegExp(`\\b(${COUNTS.join('|')})\\b`, 'gi');

/** The numbers some words say, as digits or as words, less the ones that name work. */
function numbersIn(text: string): string[] {
  const bare = text.replace(NAME, ' ');
  return [...(bare.match(/\d+(?:,\d{3})*(?:\.\d+)?/g) ?? []).map((n) => String(Number(n.replace(/,/g, '')))), ...(bare.match(COUNT) ?? []).map((w) => String(COUNTS.indexOf(w.toLowerCase()) + 2))];
}

/** What in a summary the facts do not hold: a number, or a name. One of these is never shown. */
export function untrue(w: Written, facts: string, names: number): string[] {
  const held = new Set(numbersIn(facts));
  const all = [w.lead, w.stands, w.way].join('\n');
  return [
    ...[...new Set(numbersIn(all))].filter((n) => !held.has(n)).map((n) => `the number ${n} is not in the facts; use only a number the facts give, as they give it`),
    ...[...all.matchAll(NAME)].filter((m) => Number(m[1]) < 1 || Number(m[1]) > names).map((m) => `${m[0]} names nothing in the facts`),
  ];
}

/** What keeps a summary from being plain, or from reading true for everyone who opens it. */
export function summaryFaults(w: Written): string[] {
  const parts = [['lead', w.lead, LEAD_WORDS], ['stands', w.stands, SAY_WORDS], ['way', w.way, SAY_WORDS]] as const;
  return parts.flatMap(([name, text, most]) => [
    ...wordFaults(name, text, most, LINE_WORDS),
    ...(/\b(you|your|yours)\b/i.test(text) ? [`"${name}" says "you"; more than one person reads it, so say who`] : []),
    ...(/\b(today|yesterday|tomorrow|just now|right now|this morning)\b/i.test(text) ? [`"${name}" names a day by when it was written; it is read later too`] : []),
    ...(/[\u2013\u2014]/.test(text) ? [`"${name}" holds a dash; use a comma or a full stop`] : []),
  ]);
}

/** Words with each number that names work drawn as a link by its title. */
function linked(text: string, names: readonly Named[]): Said {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(\[\d+\])/)
    .filter(Boolean)
    .map((x) => {
      const n = /^\[(\d+)\]$/.exec(x)?.[1];
      const it = n ? names[Number(n) - 1] : undefined;
      return it ? { title: it.title, url: it.url } : x;
    });
}

export const summaryText = (w: Written, names: readonly Named[]): SummaryText => ({ lead: linked(w.lead, names), stands: linked(w.stands, names), ...(w.way.trim() ? { way: linked(w.way, names) } : {}) });
