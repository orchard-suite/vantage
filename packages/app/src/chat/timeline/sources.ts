/**
 * What an answer rests on, as the chat draws it (VANW-7618): the hub's
 * sources of a turn (turn.things), each with the number its facts carry,
 * things that repeat put together, and the apps the closed line names. A
 * fact's number is put into the words where its mark stood, as a link only
 * this chat reads. Pure.
 */
import { atMarks, type Mark } from '../../../../hub/src/sprout/fact-marks.ts';
import { sourcesIn, type HeldMark, type Source } from '../../../../hub/src/sprout/turn-things-shape.ts';
import type { TurnThings } from '../state/conversation.ts';

/** A source on the line: which of its turn's it is, and the number the facts that rest on it carry. */
export interface ShownSource extends Source {
  readonly turn: string;
  /** Its place among the turn's sources, as the hub kept them. */
  readonly index: number;
  readonly number?: number;
}

/** What the numbers in a turn's words lead to: the marks that hold, and the sources they name. */
export interface TurnCites {
  readonly turn: string;
  readonly marks: readonly HeldMark[];
  readonly sources: readonly ShownSource[];
}

/** So many of one kind that no fact names are one row. */
const REPEATS = 3;

const kindOf = (s: Source): string => `${s.app} ${s.what ?? ''} ${s.site ?? ''}`;

/** Kept by the event they come from, so a draw that changes nothing makes nothing new. */
const shownBy = new WeakMap<TurnThings, readonly ShownSource[]>();

/** A turn's sources with their numbers: what it read, in order, then each search a fact rests on. What repeats and no fact names has none. */
export function shownSources(turn: string, things: TurnThings): readonly ShownSource[] {
  const was = shownBy.get(things);
  if (was) return was;
  const cited = new Set((things.marks ?? []).map((m) => m.source));
  const all = sourcesIn(things).flatMap((s, index) => (s ? [{ ...s, turn, index }] : []));
  const loose = new Map<string, number>();
  for (const s of all) if (s.how === 'read' && !cited.has(s.index)) loose.set(kindOf(s), (loose.get(kindOf(s)) ?? 0) + 1);
  const alone = (s: ShownSource): boolean => cited.has(s.index) || (s.how === 'read' && loose.get(kindOf(s))! < REPEATS);
  let n = 0;
  const numbers = new Map([...all.filter((s) => s.how === 'read'), ...all.filter((s) => s.how === 'search')].filter(alone).map((s) => [s.index, ++n]));
  const shown = all.map((s) => (numbers.has(s.index) ? { ...s, number: numbers.get(s.index)! } : s));
  shownBy.set(things, shown);
  return shown;
}

const citesBy = new WeakMap<TurnThings, TurnCites>();

/** What the numbers in a turn's words lead to; none when no mark of it holds. */
export function turnCites(turn: string, things: TurnThings): TurnCites | undefined {
  if (!things.marks?.length) return undefined;
  const cites = citesBy.get(things) ?? { turn, marks: things.marks, sources: shownSources(turn, things) };
  citesBy.set(things, cites);
  return cites;
}

/** The source a mark names, by the mark's place in its turn's. */
export const sourceOfMark = (cites: TurnCites, mark: number): ShownSource | undefined => cites.sources.find((s) => s.index === cites.marks[mark]?.source);

/** The link a number is, which the answer's own links never are: a mark's place. */
export const CITE_LINK = /^sources\/(\d+)$/;

/** The words of a reply with a number after each fact whose mark holds. */
export function withNumbers(text: string, marks: readonly Mark[], cites: TurnCites): string {
  const drawn = marks.flatMap((m, i) => {
    const held = cites.marks.findIndex((h) => h.says === m.says);
    const number = held < 0 ? undefined : sourceOfMark(cites, held)?.number;
    // Two marks in one place that rest on one source are one number.
    const again = marks.slice(0, i).some((o) => o.at === m.at && cites.marks.find((h) => h.says === o.says)?.source === cites.marks[held]?.source);
    return number === undefined || again ? [] : [{ ...m, held, number }];
  });
  // An exclamation mark right before a link would make it a picture.
  return atMarks(text, drawn, (m) => `${text[m.at - 1] === '!' ? '\u2060' : ''}[${m.number}](sources/${m.held})`);
}

/** One row of the list: a source, or several of one kind. */
export type SourceItem = { readonly one: ShownSource } | { readonly many: readonly ShownSource[] };

/** The rows of what was read, with what repeats put together where the first of it stood. */
export function readItems(sources: readonly ShownSource[]): SourceItem[] {
  const out: SourceItem[] = [];
  const groups = new Map<string, ShownSource[]>();
  for (const s of sources) {
    if (s.how !== 'read') continue;
    if (s.number !== undefined) out.push({ one: s });
    else if (groups.has(kindOf(s))) groups.get(kindOf(s))!.push(s);
    else {
      const many = [s];
      groups.set(kindOf(s), many);
      out.push({ many });
    }
  }
  return out;
}

export const counted = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** What several of one kind are, in a word: 9 network rules. */
export function manyWords(many: readonly ShownSource[]): string {
  const what = many[0]!.what ?? 'Thing';
  const said = /^[A-Z][a-z]/.test(what) ? what.charAt(0).toLowerCase() + what.slice(1) : what;
  return counted(many.length, said, /[^aeiou]y$/.test(said) ? `${said.slice(0, -1)}ies` : /(?:s|x|ch|sh)$/.test(said) ? `${said}es` : `${said}s`);
}

/** Where a source is, under its title: Email in Outlook, Web page on example.com. */
export function whereOf(s: ShownSource): string {
  if (s.site) return `${s.what ?? 'Web page'} on ${s.site}`;
  return `${s.what ?? 'Answer'} in ${s.name}`;
}

/** What a search came to. */
export function matchesSaid(s: ShownSource): string {
  if (!s.count) return 'No matches';
  return `${counted(s.count, 'match', 'matches')}, ${s.opened ? `${s.opened} opened` : 'none opened'}`;
}

/** One name on the closed line, with a source its icon is drawn from. */
export interface NamedApp {
  readonly key: string;
  readonly name: string;
  readonly of: ShownSource;
}

/** The apps some sources are in, in the order they were reached. A site is its own, and two pages of it are one. */
export function appsOf(sources: readonly ShownSource[]): NamedApp[] {
  const by = new Map<string, NamedApp>();
  for (const s of sources) {
    const key = s.site ?? s.app;
    if (!by.has(key)) by.set(key, { key, name: s.site ?? s.name, of: s });
  }
  return [...by.values()];
}
