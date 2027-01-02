/**
 * An item's history as its page draws it (VAN-5017): every change on it,
 * newest first, one line each, whoever made it and what it changed from and
 * to. What people and agents said is in the notes over it, so a line here
 * says that a note was written and never its words again; words that are in
 * no note (the hub's to an agent, why something was taken back, what a
 * note said before an edit) stand after the line. An agent's steps in a
 * row are one line. The reader's own name reads You, and a key is a link.
 */
import type { KeyLinks } from '@vantage/model';
import type { AgentShown } from '../auth/agent-shown.ts';
import { plainText } from '../decisions/lead.ts';
import { keyedHtml } from './decisions-page.ts';
import type { TimelineBy, TimelineEntry } from './item-timeline.ts';
import { named } from './marks.ts';
import { nameOf } from './people.ts';

export interface HistoryRow {
  readonly at: string;
  readonly by: TimelineBy;
  /** The name it goes by: You for the reader. */
  readonly name: string;
  /** For an agent: how a page draws it, which names it. */
  readonly shown?: AgentShown;
  /** What happened, as HTML: an agent's steps in a row, joined. */
  readonly what: string;
  /** Each field it changed, and words no note holds, as HTML. */
  readonly more: readonly string[];
  /** What its agent first wrote, where the hub said it again in plainer words and no note shows it. */
  readonly first?: string;
}

export interface HistoryModel {
  readonly rows: readonly HistoryRow[];
  /** How many changes there are, older ones it leaves out among them. */
  readonly total: number;
  readonly older: number;
  /** The kinds of writer in it, in the filter's order. */
  readonly kinds: readonly TimelineBy[];
}

/** A state's id as its kind names it, so a change of state reads as the track does. */
export type StateText = (id: string) => string | undefined;

/** A day with no time of day, as a tracker writes a date field: the day alone. */
const dayOnly = (v: string): string => v.replace(/^(\d{4}-\d{2}-\d{2})[ T]00:00:00(?:\.0+)?$/, '$1');

/** A field's value as the reader reads it: the reader's own name, alone or in a list of people, reads You. */
const asRead = (v: string, me: string | undefined): string => {
  const said = named(dayOnly(v));
  const mine = me ? nameOf(me) : undefined;
  return mine ? said.split(', ').map((x) => (x === mine ? 'You' : x)).join(', ') : said;
};

function changeOf(c: TimelineEntry['changes'][number], keys: KeyLinks, me: string | undefined, states: StateText): string {
  const read = (v: string): string => keyedHtml(c.field === 'State' ? (states(v) ?? v) : asRead(v, me), keys);
  const field = keyedHtml(c.field, new Map());
  if (c.from === undefined && c.to === undefined) return `${field} changed`;
  // A field set for the first time says only what it became.
  return c.from === undefined ? `${field}: ${read(c.to!)}` : `${field}: ${read(c.from)} to ${c.to === undefined ? 'none' : read(c.to)}`;
}

/** An agent's line with no words of its own: a step that joins its neighbors. */
const step = (e: TimelineEntry): boolean => e.by === 'agent' && !e.text && !e.first && !e.proof?.length;

/** The history, newest first; `me` is the reader's address, and `said` the events the notes hold, by their place in the log. */
export function historyModel(entries: readonly TimelineEntry[], older: number, keys: KeyLinks, { me, states = () => undefined, said = new Set() }: { readonly me?: string | undefined; readonly states?: StateText; readonly said?: ReadonlySet<number> } = {}): HistoryModel {
  const moreOf = (e: TimelineEntry): string[] => [
    ...e.changes.map((c) => changeOf(c, keys, me, states)),
    ...(e.proof?.length ? [`Proof: ${e.proof.map((x) => keyedHtml(x, keys)).join(', ')}`] : []),
    ...(e.text && !(e.position !== undefined && said.has(e.position)) ? [keyedHtml(plainText(e.text), keys)] : []),
  ];
  const rows: HistoryRow[] = [];
  const newest = [...entries].reverse();
  for (let k = 0; k < newest.length; ) {
    const run = [newest[k]!];
    while (k + run.length < newest.length && step(newest[k + run.length]!) && step(run[0]!) && newest[k + run.length]!.who === run[0]!.who) run.push(newest[k + run.length]!);
    k += run.length;
    const e = run[0]!;
    const steps = [...run].reverse();
    rows.push({
      at: e.at,
      by: e.by,
      name: e.by === 'person' ? (me && e.who === me ? 'You' : nameOf(e.who)) : e.who,
      ...(e.shown ? { shown: e.shown } : {}),
      what: steps.map((x) => keyedHtml(x.what, keys, true)).join('; ') + (e.by === 'rule' && e.for ? `, pressed by ${keyedHtml(nameOf(e.for), new Map())}` : ''),
      more: steps.flatMap(moreOf),
      ...(e.first && !(e.position !== undefined && said.has(e.position)) ? { first: e.first } : {}),
    });
  }
  const kinds = (['person', 'agent', 'proof', 'rule', 'tracker'] as const).filter((b) => entries.some((e) => e.by === b));
  return { rows, total: entries.length + older, older, kinds };
}
