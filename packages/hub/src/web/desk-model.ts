/**
 * The Inbox's model (VAN-5017, VAN-5024, VAN-5044): only what asks the
 * reader for something, by lane, heaviest first, beside the open row's
 * card; upkeep in batches apart from it; what the hub told them under
 * Updates; and what they snoozed. A row leads with what to do, and says
 * what it is about under it. Work the reader holds is never here: it is in
 * Orchestrate's Work tab. Pure, so the Inbox in the browser draws it.
 */
import type { Desk, DeskRow, PlanFacts } from '../desk/queue.ts';
import type { UpkeepBatch } from '../desk/upkeep.ts';
import type { AdminAsk } from '../desk/admin-asks.ts';
import type { Asked } from '../tracking/asked.ts';
import type { FloorRun } from '../floor/read.ts';
import { isAsk, type Lane } from '../desk/words.ts';
import { calendarDay } from '../day.ts';
import type { Prose, StageAt } from './desk-stage-model.ts';
import { runStand, STAND_WORD } from '../jobs/run-state.ts';

/** The Inbox's tabs (VAN-5044 point 2): the reader's move, upkeep, news, everything the reader asked for (VAN-3155 point 14), what is snoozed, and an admin's own (VAN-5048 point 5). */
export const INBOX_TABS = ['needs', 'upkeep', 'updates', 'requests', 'snoozed', 'admin'] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

/** How the Inbox shows, kept for each person (`inbox.view`): the list beside the card, the card alone, or the list alone. */
export const INBOX_VIEWS = ['inbox', 'focus', 'list'] as const;
export type InboxView = (typeof INBOX_VIEWS)[number];

/** The Inbox's address. */
export const INBOX = '/inbox';

/** The Inbox's address with a tab, a row open, a lane to narrow the asks to, and a view for this visit. */
export function deskHref(tab: InboxTab, open?: string, o: { readonly lane?: Lane | undefined; readonly view?: InboxView | undefined } = {}): string {
  const p = new URLSearchParams();
  if (tab !== 'needs') p.set('tab', tab);
  if (o.lane) p.set('lane', o.lane);
  if (o.view) p.set('view', o.view);
  if (open) p.set('open', open);
  const q = p.toString();
  return q ? `${INBOX}?${q}` : INBOX;
}

/** The tabs whose rows are no asks of the Desk, so none opens a card beside it. */
const OPENS_NO_CARD: ReadonlySet<InboxTab> = new Set(['requests', 'snoozed', 'admin']);

/** The rows a tab lists: the asks (one lane of them when narrowed), upkeep, or the mentions that ask nothing. */
export function rowsOf(desk: Desk, tab: InboxTab, lane?: Lane): readonly DeskRow[] {
  if (tab === 'upkeep') return desk.rows.filter((r) => r.lane === 'check');
  if (tab === 'updates') return desk.mentioned;
  if (OPENS_NO_CARD.has(tab)) return [];
  return desk.rows.filter((r) => isAsk(r.lane) && (!lane || r.lane === lane));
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
    if (isAsk(r.lane)) counts.all--;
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
export const HINT: Record<Lane, string> = { approve: 'First, what holds up the most', answer: 'First, the answer that frees the most work', do: 'Only you can do these', decide: '', start: '', check: 'By what it frees' };

export type Glyph = 'approve' | 'waiting' | 'stopped' | 'decide' | 'review' | 'freed' | 'noticed' | 'mention' | 'task';
export type Tone = 'amber' | 'red' | 'vio' | 'blue' | 'green' | 'slate';

/** A row's mark, its tone, and its one word; a ruling that holds work says what it holds (VAN-0025). */
export function lookOf(r: DeskRow): { readonly glyph: Glyph; readonly tone: Tone; readonly word: string } {
  const look = kindLook(r);
  return r.holds?.length ? { ...look, word: `${look.word}, holds ${r.holds.length === 1 ? r.holds[0] : `${r.holds.length} items`}` } : look;
}

/** What waits at the gate, in a word or two, by the row's `what`. */
const GATE_WORD: Readonly<Record<string, string>> = { connector: 'Connector waits', publication: 'Publication waits', 'agent version': 'New agent version', 'tool version': 'New tool version' };

function kindLook(r: DeskRow): { readonly glyph: Glyph; readonly tone: Tone; readonly word: string } {
  switch (r.form) {
    case 'approval':
      return { glyph: 'approve', tone: 'amber', word: 'Approve' };
    case 'gate':
      return { glyph: 'approve', tone: 'amber', word: GATE_WORD[r.what] ?? 'Approve' };
    case 'proposal':
      return { glyph: 'approve', tone: 'amber', word: 'Roadmap change' };
    case 'move':
      return r.lane === 'start' ? { glyph: 'freed', tone: 'slate', word: 'Yours to start' } : { glyph: 'approve', tone: 'amber', word: 'Your move' };
    case 'task':
      return { glyph: 'task', tone: 'blue', word: 'To do' };
    case 'question':
      if (r.lane === 'do') return { glyph: 'task', tone: 'blue', word: 'Yours to do' };
      return r.agent === 'stopped' ? { glyph: 'stopped', tone: 'red', word: 'Stopped' } : { glyph: 'waiting', tone: 'vio', word: 'Needs your answer' };
    case 'mention':
      return { glyph: 'mention', tone: 'vio', word: 'Asks you' };
    case 'record':
      return { glyph: 'decide', tone: 'blue', word: r.what === 'clash' ? 'Revision to write again' : r.what === 'revision' ? 'Revision' : r.what === 'move' ? 'Record move' : 'Proposed record' };
    case 'batch':
      return { glyph: 'decide', tone: 'blue', word: 'Proposed records' };
    case 'conflict':
      return r.plain ? { glyph: 'review', tone: 'green', word: 'Settled by an agent' } : { glyph: 'decide', tone: 'blue', word: 'Conflict' };
    case 'orphan':
      return { glyph: 'review', tone: 'green', word: 'Shipped, not marked done' };
    case 'freed':
      return { glyph: 'freed', tone: 'green', word: 'Free to start' };
    case 'stopped':
      return { glyph: 'stopped', tone: 'red', word: 'Stopped' };
    case 'due':
      return { glyph: 'approve', tone: r.what === 'overdue' ? 'red' : 'amber', word: r.what === 'overdue' ? 'Overdue' : 'Due soon' };
    case 'insight':
      return { glyph: 'noticed', tone: 'slate', word: 'Noticed' };
    case 'review':
      return { glyph: 'waiting', tone: 'vio', word: 'Sprint review' };
    case 'unasked':
      return { glyph: 'review', tone: 'green', word: 'Off your Inbox' };
  }
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A sprint's days and how much of it shipped, as one line. */
function planLine(p: PlanFacts): string {
  const days = p.start && p.end ? `${calendarDay(p.start)} to ${calendarDay(p.end)}` : p.end ? `to ${calendarDay(p.end)}` : '';
  return [days, p.shipped ? `${p.shipped} of ${p.items} shipped` : plural(p.items, 'item')].filter(Boolean).join(', ');
}

/** A row in two lines: what to do, then what it is about. */
export function leadOf(r: DeskRow): { readonly lead: string; readonly sub: string } {
  const { word } = lookOf(r);
  switch (r.form) {
    case 'question': {
      const lead = r.head ?? r.asks;
      return lead ? { lead, sub: r.title } : { lead: r.title, sub: detailOf(r) };
    }
    case 'move':
      return r.plan ? { lead: `Run ${r.title}?`, sub: planLine(r.plan) } : { lead: r.title, sub: `${word}, ${detailOf(r)}` };
    case 'review':
      return { lead: r.title, sub: r.asks ?? detailOf(r) };
    case 'task':
      return { lead: r.title, sub: 'mark it done when it is' };
    case 'proposal': {
      const space = r.space === 'Your space' ? 'your space' : (r.space ?? r.where);
      return { lead: r.title, sub: r.effort?.detail ? `${r.effort.detail} to ${space}` : `a proposal for ${space}` };
    }
    default:
      return { lead: r.title, sub: `${word}, ${detailOf(r)}` };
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
  /** The plan the news is about, where a plan started by itself. */
  readonly plan?: string;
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
  readonly lines: readonly { readonly n: number; readonly line: Prose; readonly evidence: Prose | null; readonly picture?: { readonly name: string; readonly src: string } }[];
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

/** How a job run's state reads to a person, by the one list of run states. */
export const stateWord = (state: string): { readonly word: string; readonly tone: string } => STAND_WORD[runStand(state)];

export interface DeskModel {
  readonly desk: Desk;
  readonly tab: InboxTab;
  /** The lane the asks are narrowed to, when they are. */
  readonly lane?: Lane;
  /** How the Inbox shows: the reader's pick, or the one this visit asked for. */
  readonly view: InboxView;
  /** Upkeep as batches, each cleared by one act (VAN-5044 point 3). */
  readonly upkeep: readonly UpkeepBatch[];
  /** What waits on an admin, worst first, for an admin alone (VAN-5048 point 5). */
  readonly admin?: readonly AdminAsk[];
  /** Everything the reader asked for, on its own tab; elsewhere only how much of it is open or not sent. */
  readonly requests: { readonly n: number; readonly list?: Asked };
  /** The reader's open work, as Orchestrate's Work tab counts it. */
  readonly work: { readonly n: number; readonly href: string };
  /** The open row's id, or the open stack's. */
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
  /** When it comes back, as a person reads it; none for a task that follows its work. */
  readonly until?: string;
  readonly auto: boolean;
  /** A task's work that is not now yet, as its key and title: it comes back when that work moves to now. */
  readonly follows?: string;
}
