/**
 * The Desk's model (VAN-5017, VAN-5024): the queue of what waits on the
 * reader by what they must do, heaviest first; the open row's stage; what
 * the hub told them this week; their load; their jobs; and their agents at
 * work. A row says what it is by its mark and one colored word, and why it
 * sits where it does. Pure, so the Desk in the browser draws it.
 */
import type { Desk, DeskRow } from '../desk/queue.ts';
import type { FloorRun } from '../floor/read.ts';
import type { Lane } from '../desk/words.ts';
import type { StageAt } from './desk-stage-model.ts';

export type DeskTab = Lane | 'all' | 'mentioned';

/** The Desk's address with a tab and a row open. */
export function deskHref(tab: DeskTab, open?: string): string {
  const p = new URLSearchParams();
  if (tab !== 'all') p.set('tab', tab);
  if (open) p.set('open', open);
  const q = p.toString();
  return q ? `/?${q}` : '/';
}

/** The rows a tab lists. */
export function rowsOf(desk: Desk, tab: DeskTab): readonly DeskRow[] {
  return tab === 'all' ? desk.rows : tab === 'mentioned' ? desk.mentioned : desk.rows.filter((r) => r.lane === tab);
}

/**
 * The Desk without the rows the reader just acted on, its counts lowered to
 * match. The queue is kept by a worker (VAN-3123), so a read straight after
 * an act may still hold the row; the page leaves it out until it is gone.
 */
export function withoutRows(desk: Desk, done: ReadonlySet<string>): Desk {
  if (!done.size) return desk;
  const left = desk.rows.filter((r) => !done.has(r.id));
  const counts = { ...desk.counts };
  for (const r of desk.rows) if (done.has(r.id)) {
    counts[r.lane]--;
    counts.all--;
  }
  return { ...desk, rows: left, mentioned: desk.mentioned.filter((r) => !done.has(r.id)), counts };
}

/** Review shows at least this many rows before it folds the rest. */
export const FOLD_MIN = 3;

/** Where a lane folds: after its last row that frees something or reaches a milestone, and never before FOLD_MIN. */
export function foldAt(rows: readonly DeskRow[], lane: Lane): number {
  if (lane !== 'check') return rows.length;
  let last = 0;
  rows.forEach((r, n) => {
    if (r.weight.frees || r.weight.milestone) last = n + 1;
  });
  return Math.min(rows.length, Math.max(FOLD_MIN, last));
}

/** What each lane's heading says of its order. */
export const HINT: Record<Lane, string> = { approve: 'Waits on your yes', answer: 'By what your answer frees', do: 'By what finishing frees', decide: 'By what waits on it', check: 'By what it frees' };

export type Glyph = 'approve' | 'waiting' | 'stopped' | 'decide' | 'review' | 'freed' | 'noticed' | 'mention' | 'task';
export type Tone = 'amber' | 'red' | 'vio' | 'blue' | 'green' | 'slate';

/** A row's mark, its tone, and its one word. */
export function lookOf(r: DeskRow): { readonly glyph: Glyph; readonly tone: Tone; readonly word: string } {
  switch (r.form) {
    case 'approval':
      return { glyph: 'approve', tone: 'amber', word: 'Approve' };
    case 'gate':
      return { glyph: 'approve', tone: 'amber', word: r.what === 'connector' ? 'Connector waits' : 'Publication waits' };
    case 'proposal':
      return { glyph: 'approve', tone: 'amber', word: 'Plan change' };
    case 'move':
      return { glyph: 'approve', tone: 'amber', word: 'Your move' };
    case 'task':
      return { glyph: 'task', tone: 'blue', word: 'To do' };
    case 'question':
      return r.agent === 'stopped' ? { glyph: 'stopped', tone: 'red', word: 'Stopped' } : { glyph: 'waiting', tone: 'vio', word: 'Needs your answer' };
    case 'mention':
      return { glyph: 'mention', tone: 'vio', word: 'Asks you' };
    case 'record':
      return { glyph: 'decide', tone: 'blue', word: r.what === 'revision' ? 'Revision' : r.what === 'move' ? 'Record move' : 'Proposed record' };
    case 'conflict':
      return { glyph: 'decide', tone: 'blue', word: 'Conflict' };
    case 'orphan':
      return { glyph: 'review', tone: 'green', word: 'Shipped, not marked done' };
    case 'unproven':
      return { glyph: 'review', tone: 'green', word: 'Done, not proven' };
    case 'freed':
      return { glyph: 'freed', tone: 'green', word: 'Free to start' };
    case 'stopped':
      return { glyph: 'stopped', tone: 'red', word: 'Stopped' };
    case 'due':
      return { glyph: 'approve', tone: r.what === 'overdue' ? 'red' : 'amber', word: r.what === 'overdue' ? 'Overdue' : 'Due soon' };
    case 'insight':
      return { glyph: 'noticed', tone: 'slate', word: 'Noticed' };
    case 'stale':
      return { glyph: 'noticed', tone: 'slate', word: r.what === 'old link' ? 'Old link' : r.what };
  }
}

/** What follows a row's word: the space, or what it waits on when that says more. */
export function detailOf(r: DeskRow): string {
  switch (r.form) {
    case 'approval':
    case 'move':
    case 'mention':
    case 'stopped':
    case 'due':
      return r.where;
    default:
      return r.space ?? r.where;
  }
}

/** One thing the hub told the reader this week, notices about one thing folded into its newest. */
export interface Told {
  readonly outcome: string;
  readonly line: string;
  readonly at: string;
}

/** An item of the reader's that shipped lately (VAN-3135): to look at, never to act on. */
export interface ShippedView {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly state: string;
  readonly at: string;
  readonly space: { readonly slug: string; readonly name: string };
  readonly pictures: readonly { readonly name: string; readonly src: string }[];
  /** Each line of its Done when with what proved it, null while open. */
  readonly lines: readonly { readonly n: number; readonly text: string; readonly evidence: string | null; readonly picture?: { readonly name: string; readonly src: string } }[];
  readonly live: string | null;
}

/** One thing the reader, an agent of theirs, or a job of theirs did, newest first in the timeline. */
export interface EntryView {
  readonly id: string;
  readonly at: string;
  readonly kind: 'move' | 'change' | 'run' | 'job';
  readonly who: { readonly id: string; readonly label: string; readonly kind: 'you' | 'agent' | 'job' };
  readonly space: { readonly slug: string; readonly name: string } | null;
  readonly text: string;
  readonly href: string | null;
  /** A job's run keeps its Ask. */
  readonly ask?: string;
  /** A job's run: how it stands, and what it made in words, its line opening its delivery. */
  readonly run?: { readonly state: string; readonly made: string | null };
  /** A job's move or tick, with Undo when it can be undone and Dismiss always. */
  readonly act?: { readonly id: string; readonly undo: boolean };
  readonly fresh?: true;
}

/** What a job's run made for the reader (VAN-5040): one tap to each thing, Undo for the whole run, and each move or tick it still holds open. */
export interface DeliveryView {
  readonly run: string;
  readonly template: string;
  readonly at: string;
  readonly state: string;
  readonly words: string;
  readonly things: readonly { readonly kind: 'note' | 'measure' | 'move' | 'file' | 'filed' | 'page' | 'report'; readonly title: string; readonly href: string }[];
  readonly acts: readonly { readonly id: string; readonly title: string; readonly href: string; readonly undo: boolean }[];
  readonly fresh: boolean;
  /** The workspace a workspace job ran for, by name, on its admins' Desks; null for the reader's own job. */
  readonly space: string | null;
}

/** How a run's state reads to a person. */
export function stateWord(state: string): { readonly word: string; readonly tone: string } {
  const s = state.toLowerCase();
  if (s === 'done' || s === 'succeeded' || s === 'completed') return { word: 'Done', tone: 'ok' };
  if (s === 'failed' || s === 'error') return { word: 'Failed', tone: 'bad' };
  if (s === 'refused') return { word: 'Not run', tone: 'bad' };
  if (s === 'held') return { word: 'Held back', tone: 'warn' };
  if (s === 'sent' || s === 'queued') return { word: 'Sent', tone: '' };
  return { word: 'Running', tone: 'info' };
}

export interface DeskModel {
  readonly desk: Desk;
  readonly tab: DeskTab;
  /** The open row's id. */
  readonly open?: string;
  readonly stage: StageAt;
  readonly told: readonly Told[];
  /** The reader's open items against how fast they usually finish, when they hold any. */
  readonly load?: { readonly text: string; readonly over: boolean };
  /** Why approvals from other systems are not shown, when they are not. */
  readonly elsewhere?: string;
  readonly floor: { readonly working: readonly FloorRun[]; readonly stopped: readonly FloorRun[] };
  readonly shipped: readonly ShippedView[];
  readonly timeline: readonly EntryView[];
  /** What the reader's jobs made, newest first. */
  readonly delivered: readonly DeliveryView[];
  /** The side panel's part the address asked for, and the delivery to open in it. */
  readonly side?: { readonly part: 'delivered'; readonly run?: string };
  /** The reader's user id: a question waits on them. */
  readonly reader: string;
  /** What the reader snoozed, or what snoozed itself, soonest back first (VAN-3141). */
  readonly snoozed: readonly SnoozedView[];
}

/** One snoozed item on the Desk's Snoozed list. */
export interface SnoozedView {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** When it comes back, as a person reads it. */
  readonly until: string;
  readonly auto: boolean;
}
