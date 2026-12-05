/**
 * An item's activity as the app draws it (item-timeline.ts folds it):
 * newest first, each entry with who wrote it, its words, and the fields it
 * changed, old to new. An agent's run of lines with no words of its own
 * (its claim, its start, its moves, its stop) folds into one row with its
 * steps behind it. Keys in its words come as links.
 */
import type { KeyLinks } from '@vantage/model';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import { named } from './marks.ts';
import { nameOf } from './people.ts';
import { trackerName } from '../tracking/mirrored.ts';
import type { Prose } from './desk-stage-model.ts';
import type { TimelineBy, TimelineEntry } from './item-timeline.ts';

/** One field's change: old to new, or only that it changed when its values are too long to keep. */
export type TlChange = { readonly field: string; readonly changed: true } | { readonly field: string; readonly from?: string; readonly to?: Prose };

export type TlRow =
  | {
      readonly kind: 'one';
      readonly by: TimelineBy;
      /** The person's address, the agent's label, the tracker, or Proof: what its face draws. */
      readonly who: string;
      /** The name it goes by on the row: You for the reader. */
      readonly name: string;
      /** For a tracker's entry: its mark's words. */
      readonly tracker?: string;
      readonly forWhom?: string;
      readonly what: Prose;
      readonly at: string;
      readonly edited: boolean;
      readonly changes: readonly TlChange[];
      readonly text?: Prose;
      readonly proof: readonly string[];
      /** A note the reader may edit or retract: its id and words. */
      readonly note?: { readonly id: number; readonly text: string };
    }
  | { readonly kind: 'fold'; readonly who: string; readonly first: string; readonly last: string; readonly steps: readonly { readonly what: Prose; readonly changes: readonly TlChange[] }[] };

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

const changeOf = (c: TimelineEntry['changes'][number], keys: KeyLinks): TlChange =>
  c.from === undefined && c.to === undefined ? { field: c.field, changed: true } : { field: c.field, ...(c.from !== undefined ? { from: named(dayOnly(c.from)) } : {}), ...(c.to !== undefined ? { to: { html: keyedHtml(named(dayOnly(c.to)), keys) } } : {}) };

/** An agent's line with no words and no proof of its own: bookkeeping that folds with its neighbors. */
const quiet = (e: TimelineEntry): boolean => e.by === 'agent' && !e.text && !e.proof?.length && !e.note;

/** The timeline, newest first; `me` is the reader's address, so an agent acting for them says no "for". */
export function timelineModel(entries: readonly TimelineEntry[], older: number, keys: KeyLinks, me?: string): TimelineModel {
  const one = (e: TimelineEntry, i: number): TlRow => ({
    kind: 'one',
    by: e.by,
    who: e.by === 'tracker' ? (e.tracker ?? e.who) : e.who,
    name: e.by === 'person' ? (me && e.who === me ? 'You' : nameOf(e.who)) : e.who,
    ...(e.by === 'tracker' ? { tracker: `From ${trackerName(e.tracker ?? e.who)}` } : {}),
    ...(e.for && e.for !== me ? { forWhom: nameOf(e.for) } : {}),
    what: { html: keyedHtml(e.what, keys) },
    at: e.at,
    edited: !!e.note?.edited,
    changes: e.changes.map((c) => changeOf(c, keys)),
    ...(e.text ? { text: { html: bodyHtml(`tl-${i}`, e.text, keys) } } : {}),
    proof: e.proof ?? [],
    ...(e.note?.may ? { note: { id: e.note.id, text: e.note.text } } : {}),
  });
  const rows: TlRow[] = [];
  const newest = entries.map((e, i) => ({ e, i })).reverse();
  for (let k = 0; k < newest.length; ) {
    const run = [newest[k]!];
    while (k + run.length < newest.length && quiet(newest[k + run.length]!.e) && quiet(run[0]!.e) && newest[k + run.length]!.e.who === run[0]!.e.who) run.push(newest[k + run.length]!);
    k += run.length;
    if (run.length < 2) rows.push(one(run[0]!.e, run[0]!.i));
    else rows.push({ kind: 'fold', who: run[0]!.e.who, first: run[run.length - 1]!.e.at, last: run[0]!.e.at, steps: [...run].reverse().map(({ e }) => ({ what: { html: keyedHtml(e.what, keys) }, changes: e.changes.map((c) => changeOf(c, keys)) })) });
  }
  const kinds = (['person', 'agent', 'proof', 'tracker'] as const).filter((b) => entries.some((e) => e.by === b));
  return { rows, total: entries.length, older, kinds };
}
