/**
 * An item's activity as the app draws it (item-timeline.ts folds it):
 * newest first, each entry with who wrote it, its words, and the fields it
 * changed, old to new. An agent's run of lines with no words of its own
 * (its claim, its start, its moves, its stop) folds into one row that says
 * how it ended, how long it took, and what it spent, with its steps behind it. The
 * reader's own name reads You. Keys in its words come as links.
 */
import type { KeyLinks } from '@vantage/model';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import type { FileLookup } from './item-files.ts';
import { named } from './marks.ts';
import { nameOf } from './people.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { trackerName } from '../tracking/mirrored.ts';
import type { Prose } from './desk-stage-model.ts';
import type { TimelineBy, TimelineEntry } from './item-timeline.ts';
import type { Audience, NoteFile } from '../tracking/audience.ts';
import type { Spent } from '../tracking/spend.ts';
import { usd } from '../revise/prices.ts';

/** One field's change: old to new, or only that it changed when its values are too long to keep. */
export type TlChange = { readonly field: string; readonly changed: true } | { readonly field: string; readonly from?: string; readonly to?: Prose };

export type TlRow =
  | {
      readonly kind: 'one';
      readonly by: TimelineBy;
      /** The person's address, the agent's label, the tracker, or Proof: what its face draws. */
      readonly who: string;
      /** For an agent's entry: how a page draws it. */
      readonly shown?: AgentShown;
      /** The name it goes by on the row: You for the reader. */
      readonly name: string;
      /** For a tracker's entry: its mark's words. */
      readonly tracker?: string;
      readonly forWhom?: string;
      /** Whose name that is: their address. */
      readonly forWho?: string;
      readonly what: Prose;
      readonly at: string;
      readonly edited: boolean;
      readonly changes: readonly TlChange[];
      readonly text?: Prose;
      readonly proof: readonly string[];
      /** A note the reader may edit or retract: its id and words. */
      readonly note?: { readonly id: number; readonly text: string };
      /** On a request read whole: who reads the note. */
      readonly audience?: Audience;
      /** The files the note names and does not draw, each with where it opens in place while the item holds it. */
      readonly files?: readonly (NoteFile & { readonly href?: string })[];
      /** What the agent's run spent on the item by this line, in a few words. */
      readonly spent?: string;
    }
  | {
      readonly kind: 'fold';
      readonly who: string;
      readonly shown?: AgentShown;
      readonly first: string;
      readonly last: string;
      /** How its run went, in a few words: how it ended when it stopped, how long it took, and its steps. */
      readonly says: string;
      readonly steps: readonly { readonly what: Prose; readonly changes: readonly TlChange[] }[];
    };

export interface TimelineModel {
  readonly rows: readonly TlRow[];
  readonly total: number;
  /** How many of its oldest events it leaves out. */
  readonly older: number;
  /** The kinds of writer in it, in the filter's order. */
  readonly kinds: readonly TimelineBy[];
}

/** A day with no time of day, as a tracker writes a date field: the day alone. */
const dayOnly = (v: string): string => v.replace(/^(\d{4}-\d{2}-\d{2})[ T]00:00:00(?:\.0+)?$/, '$1');

/** A field's value as the reader reads it: the reader's own name, alone or in a list of people, reads You. */
const asRead = (v: string, me: string | undefined): string => {
  const said = named(dayOnly(v));
  const mine = me ? nameOf(me) : undefined;
  return mine ? said.split(', ').map((x) => (x === mine ? 'You' : x)).join(', ') : said;
};

/** A state's id as its kind names it, so a change of state reads as the track does. */
export type StateText = (id: string) => string | undefined;

const changeOf = (c: TimelineEntry['changes'][number], keys: KeyLinks, me: string | undefined, states: StateText): TlChange => {
  if (c.from === undefined && c.to === undefined) return { field: c.field, changed: true };
  const read = (v: string): string => (c.field === 'State' ? (states(v) ?? v) : asRead(v, me));
  return { field: c.field, ...(c.from !== undefined ? { from: read(c.from) } : {}), ...(c.to !== undefined ? { to: { html: keyedHtml(read(c.to), keys) } } : {}) };
};

/** The words a stop line says after "stopped working on it", or that it stopped. */
const STOPPED = 'stopped working on it';

/** Tokens as a person reads them: 950, 12k, 1.4M. */
const tokens = (n: number): string => (n < 1000 ? String(Math.round(n)) : n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(1)}M`);

/** What a run spent, in a few words: its cost at API prices, and its peak context when it reported one. */
export function spentSays(s: Spent): string {
  return [`${usd(s.usd)} at API prices`, ...(s.peak ? [`peak ${tokens(s.peak)} tokens`] : [])].join(', ');
}

/** How an agent's folded run went: how it ended, if its newest line stopped it, how long it took, its steps, and what it spent. */
function foldSays(steps: readonly TimelineEntry[]): string {
  const newest = steps[steps.length - 1]!;
  const ended = newest.what.startsWith(STOPPED) ? (newest.what.slice(STOPPED.length).replace(/^:\s*/, '') || 'it stopped') : undefined;
  const minutes = Math.round((Date.parse(newest.at) - Date.parse(steps[0]!.at)) / 60_000);
  const took = minutes < 1 ? 'under a minute' : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  const spent = steps.reduce<Spent | undefined>((a, e) => (e.spent ? { usd: (a?.usd ?? 0) + e.spent.usd, tokens: (a?.tokens ?? 0) + e.spent.tokens, peak: Math.max(a?.peak ?? 0, e.spent.peak) } : a), undefined);
  return [ended ? ended.charAt(0).toUpperCase() + ended.slice(1) : undefined, took, `${steps.length} steps`, ...(spent ? [spentSays(spent)] : [])].filter(Boolean).join(', ');
}

/** An agent's line with no words and no proof of its own: bookkeeping that folds with its neighbors. */
const quiet = (e: TimelineEntry): boolean => e.by === 'agent' && !e.text && !e.proof?.length && !e.note;

/** The timeline, newest first; `me` is the reader's address, so an agent acting for them says no "for". */
export function timelineModel(entries: readonly TimelineEntry[], older: number, keys: KeyLinks, me?: string, states: StateText = () => undefined, attached?: FileLookup): TimelineModel {
  const one = (e: TimelineEntry, i: number): TlRow => {
    // A file the words draw is not named again under them.
    const drawn = new Set<string>();
    const lookup = attached && ((name: string) => {
      const f = attached(name);
      if (f) drawn.add(f.id);
      return f;
    });
    const text = e.text ? { html: bodyHtml(`tl-${i}`, e.text, keys, lookup) } : undefined;
    const files = (e.files ?? []).filter((f) => !drawn.has(f.id)).map((f) => {
      const href = attached?.(f.id)?.href;
      return { id: f.id, name: f.name, ...(href ? { href } : {}) };
    });
    return {
      kind: 'one',
      by: e.by,
      who: e.by === 'tracker' ? (e.tracker ?? e.who) : e.who,
      ...(e.shown ? { shown: e.shown } : {}),
      name: e.by === 'person' ? (me && e.who === me ? 'You' : nameOf(e.who)) : e.who,
      ...(e.by === 'tracker' ? { tracker: `From ${trackerName(e.tracker ?? e.who)}` } : {}),
      ...(e.for && e.for !== me ? { forWhom: nameOf(e.for), forWho: e.for } : {}),
      what: { html: keyedHtml(e.what, keys, true) },
      at: e.at,
      edited: !!e.note?.edited,
      changes: e.changes.map((c) => changeOf(c, keys, me, states)),
      ...(text ? { text } : {}),
      proof: e.proof ?? [],
      ...(e.note?.audience ? { audience: e.note.audience } : {}),
      ...(files.length ? { files } : {}),
      ...(e.note?.may ? { note: { id: e.note.id, text: e.note.text } } : {}),
      ...(e.spent ? { spent: spentSays(e.spent) } : {}),
    };
  };
  const rows: TlRow[] = [];
  const newest = entries.map((e, i) => ({ e, i })).reverse();
  for (let k = 0; k < newest.length; ) {
    const run = [newest[k]!];
    while (k + run.length < newest.length && quiet(newest[k + run.length]!.e) && quiet(run[0]!.e) && newest[k + run.length]!.e.who === run[0]!.e.who) run.push(newest[k + run.length]!);
    k += run.length;
    if (run.length < 2) rows.push(one(run[0]!.e, run[0]!.i));
    else {
      const oldest = [...run].reverse().map(({ e }) => e);
      rows.push({ kind: 'fold', who: run[0]!.e.who, ...(run[0]!.e.shown ? { shown: run[0]!.e.shown } : {}), first: run[run.length - 1]!.e.at, last: run[0]!.e.at, says: foldSays(oldest), steps: oldest.map((e) => ({ what: { html: keyedHtml(e.what, keys, true) }, changes: e.changes.map((c) => changeOf(c, keys, me, states)) })) });
    }
  }
  const kinds = (['person', 'agent', 'proof', 'rule', 'tracker'] as const).filter((b) => entries.some((e) => e.by === b));
  return { rows, total: entries.length, older, kinds };
}
