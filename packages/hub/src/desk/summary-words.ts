/**
 * How the hub holds Sprout to an item's facts: every number in a summary is
 * one the facts hold, and other work is named by its number in the facts,
 * which the page draws as a link by its title. A summary that breaks either
 * is written again, and never shown.
 */
import { wordFaults } from '../tracking/explain-words.ts';
import type { Said, SummaryText } from './summary-shape.ts';

/** The most words each part holds, and the most in a sentence of the story and of the rest. A name counts as one word. */
export const LEAD_WORDS = 170;
export const PICK_WORDS = 60;
export const SAY_WORDS = 40;
export const STORY_LINE_WORDS = 28;
export const LINE_WORDS = 20;

/** What opens the facts' line that says which choice whoever asked would make. With no such line, nobody recommends anything. */
export const PICKED = 'The choice whoever asked recommends:';

/** Something the facts name, by its number there: the first is [1]. */
export interface Named {
  readonly title: string;
  readonly url: string;
}

export interface Written {
  readonly lead: string;
  readonly pick: string;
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

/** What some words say that the facts do not hold: a number, or a name. */
export function unheld(text: string, facts: string, names: number): string[] {
  const held = new Set(numbersIn(facts));
  return [
    ...[...new Set(numbersIn(text))].filter((n) => !held.has(n)).map((n) => `the number ${n} is not in the facts; use only a number the facts give, as they give it`),
    ...[...text.matchAll(NAME)].filter((m) => Number(m[1]) < 1 || Number(m[1]) > names).map((m) => `${m[0]} names nothing in the facts`),
  ];
}

/** What in a summary the facts do not hold: a number, a name, or a recommendation nobody made. One of these is never shown. */
export function untrue(w: Written, facts: string, names: number): string[] {
  return [
    ...unheld([w.lead, w.pick, w.stands, w.way].join('\n'), facts, names),
    ...(w.pick.trim() && !facts.includes(PICKED) ? ['nobody recommends anything in the facts, so "pick" is an empty string'] : []),
  ];
}

/** One part of what Sprout wrote: its name, its words, and the most words it and each of its sentences may hold. */
export type Part = readonly [name: string, text: string, most: number, line: number];

/** What keeps some parts from being plain, or from reading true for everyone who opens them, whenever they do. */
export const partFaults = (parts: readonly Part[]): string[] =>
  parts.flatMap(([name, text, most, line]) => [
    ...wordFaults(name, text, most, line),
    ...(/\b(you|your|yours)\b/i.test(text) ? [`"${name}" says "you"; more than one person reads it, so say who`] : []),
    ...(/\b(today|yesterday|tomorrow|just now|right now|this morning)\b/i.test(text) ? [`"${name}" names a day by when it was written; it is read later too`] : []),
    ...(/\bthe facts\b/i.test(text) ? [`"${name}" speaks of "the facts", which the reader never sees; say the thing itself, or leave it out`] : []),
    ...(/[\u2013\u2014]/.test(text) ? [`"${name}" holds a dash; use a comma or a full stop`] : []),
  ]);

/** What keeps a story and its advice from saying what other work is in plain words. */
export const numberedFaults = (parts: readonly (readonly [string, string])[]): string[] => parts.flatMap(([name, text]) => (/\[\d+\]/.test(text) ? [`"${name}" names work by its number, which draws its whole title; say what it is in a few plain words`] : []));

/** What keeps a summary from saying what whoever asked recommends, from being plain, or from reading true for everyone who opens it. */
export function summaryFaults(w: Written, facts: string): string[] {
  const quiet = !w.pick.trim() && facts.includes(PICKED) ? ['"pick" is empty, and the facts say what whoever asked recommends'] : [];
  return [...quiet, ...numberedFaults([['lead', w.lead], ['pick', w.pick]]), ...partFaults([['lead', w.lead, LEAD_WORDS, STORY_LINE_WORDS], ['pick', w.pick, PICK_WORDS, STORY_LINE_WORDS], ['stands', w.stands, SAY_WORDS, LINE_WORDS], ['way', w.way, SAY_WORDS, LINE_WORDS]])];
}

/** Words with each number that names work drawn as a link by its title. */
export function linked(text: string, names: readonly Named[]): Said {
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

export const summaryText = (w: Written, names: readonly Named[]): SummaryText => ({ lead: linked(w.lead, names), ...(w.pick.trim() ? { pick: linked(w.pick, names) } : {}), stands: linked(w.stands, names), ...(w.way.trim() ? { way: linked(w.way, names) } : {}) });
