/**
 * The widget registry's catalog (VAN-5058): every kind of widget the hub
 * draws, the sizes each offers, and what each size shows. A size is how
 * much a widget shows, never a height: its content sets how tall it is.
 * Today places each widget by the hub's own rule (`todayPlace`, VAN-5057);
 * a dashboard lets its person place them, each in order across a grid of
 * columns, as wide as its size spans. A kind that points at one thing (an
 * item, a program, an Orrery query or action) goes only on a dashboard,
 * never on Today (VAN-5059 point 5), and so does the list of Orrery actions
 * a person may run (VAN-5058 point 8). A new kind is a line here, its read
 * (`read.ts`), and its draw in the app's registry. Pure: the hub's reads
 * and the app's draws both import it.
 */

import type { IconName } from '../web/icons.ts';

export const WIDGET_SIZES = ['s', 'm', 'l'] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];

/** Each size as Customize says it. */
export const SIZE_WORD: Readonly<Record<WidgetSize, string>> = { s: 'Small', m: 'Medium', l: 'Large' };

/** The kinds Today shows, in the order it reads them within a column. */
export const TODAY_KINDS = ['day', 'asks', 'sprout', 'agents', 'goals', 'upkeep', 'shipped', 'programs'] as const;
/** Every kind: Today's, then those only a dashboard holds. */
export const WIDGET_KINDS = [...TODAY_KINDS, 'item', 'program', 'orrery', 'action', 'actions'] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
export type TodayKind = (typeof TODAY_KINDS)[number];

/** What a kind that points at one thing names in its `ref`: an item's key, a program's scope id, an Orrery saved query's id, or an Orrery action's id. */
export type WidgetRef = 'item' | 'program' | 'orrery' | 'action';

/** How the gallery asks which thing a pointing kind shows, and what it says when there is none to pick. */
export const REF_WORDS: Readonly<Record<WidgetRef, { readonly ask: string; readonly none: string }>> = {
  item: { ask: 'Its key', none: '' },
  program: { ask: 'Which program', none: 'This hub has no program yet.' },
  orrery: { ask: 'Which saved query', none: 'You have no saved query in Orrery you may open.' },
  action: { ask: 'Which action', none: 'Orrery has no action you may run.' },
};

/** The shelves a dashboard's gallery lists the kinds on, in order. */
export const SHELVES = [
  { id: 'one', title: 'One thing' },
  { id: 'orrery', title: 'From Orrery' },
  { id: 'today', title: 'Yours, as Today shows them' },
] as const;
export type Shelf = (typeof SHELVES)[number]['id'];

/** How many of a dashboard's columns a widget spans at each size; a narrower page caps it at the columns it has. */
export const COLUMNS = 4;
export type Span = 1 | 2 | 3 | 4;

export interface WidgetInfo {
  readonly name: string;
  readonly icon: IconName;
  /** The sizes it offers, smallest first. */
  readonly sizes: readonly WidgetSize[];
  /** What each size it offers shows, as Customize says it. */
  readonly shows: Readonly<Partial<Record<WidgetSize, string>>>;
  /** How many of a dashboard's columns each size it offers spans. */
  readonly spans: Readonly<Partial<Record<WidgetSize, Span>>>;
  /** Its size on Today for a person who never picked one, and on a dashboard when it is added; absent for a kind Today never shows. */
  readonly today?: WidgetSize;
  /** What the kind points at, for a kind that shows one thing. */
  readonly ref?: WidgetRef;
  /** The gallery's shelf it is listed on. */
  readonly shelf: Shelf;
}

export const WIDGETS: Readonly<Record<WidgetKind, WidgetInfo>> = {
  day: { name: 'Your day', icon: 'clock', sizes: ['s', 'l'], shows: { s: 'Its counts and the meeting that just ended', l: 'The whole day to scale: talk, mail, work, asks, and agents' }, spans: { s: 1, l: 4 }, today: 'l' , shelf: 'today' },
  asks: { name: 'Clear these first', icon: 'inbox', sizes: ['m', 'l'], shows: { m: 'The next ask, answered in place, and 5 more', l: 'The next ask, answered in place, and 12 more' }, spans: { m: 2, l: 3 }, today: 'm' , shelf: 'today' },
  sprout: { name: 'Ask Sprout', icon: 'chat', sizes: ['m'], shows: { m: 'Questions built from this page' }, spans: { m: 2 }, today: 'm' , shelf: 'today' },
  agents: { name: 'Your agents', icon: 'bot', sizes: ['s', 'm'], shows: { s: 'How many work now, and what stopped', m: 'Each run since yesterday' }, spans: { s: 1, m: 2 }, today: 'm' , shelf: 'today' },
  goals: { name: 'Goals', icon: 'target', sizes: ['s', 'm'], shows: { s: 'How many are behind pace', m: 'Each goal against its own pace' }, spans: { s: 1, m: 2 }, today: 'm' , shelf: 'today' },
  upkeep: { name: 'Tidy up', icon: 'wrench', sizes: ['s', 'm'], shows: { s: 'How much, in how many batches', m: 'Each batch, with its act' }, spans: { s: 1, m: 2 }, today: 'm' , shelf: 'today' },
  shipped: { name: 'Shipped today', icon: 'check', sizes: ['s', 'm'], shows: { s: 'How many, hour by hour', m: 'Each thing that shipped' }, spans: { s: 1, m: 2 }, today: 'm' , shelf: 'today' },
  programs: { name: 'Your programs', icon: 'program', sizes: ['s', 'm'], shows: { s: 'How many, and the one that needs you most', m: 'Each program with its health and its work' }, spans: { s: 1, m: 2 }, today: 'm' , shelf: 'today' },
  item: { name: 'Item', icon: 'flag', sizes: ['s', 'm'], shows: { s: 'Where it stands and whose move it is', m: 'Its Done when, line by line' }, spans: { s: 1, m: 2 }, ref: 'item' , shelf: 'one' },
  program: { name: 'Program', icon: 'program', sizes: ['s', 'm'], shows: { s: 'Its health and why', m: 'Its health and its work' }, spans: { s: 1, m: 2 }, ref: 'program' , shelf: 'one' },
  orrery: { name: 'Orrery query', icon: 'table', sizes: ['m', 'l'], shows: { m: 'Its first 8 rows, as Orrery shows them to you', l: 'Its first 25 rows, as Orrery shows them to you' }, spans: { m: 2, l: 4 }, ref: 'orrery' , shelf: 'orrery' },
  action: { name: 'Orrery action', icon: 'play', sizes: ['s', 'm'], shows: { s: 'Its name, its last run, and Run', m: 'What it does, its last run, and Run' }, spans: { s: 1, m: 2 }, ref: 'action', shelf: 'orrery' },
  actions: { name: 'Orrery actions', icon: 'grid', sizes: ['m', 'l'], shows: { m: 'The first 6 actions you may run, each with Run', l: 'Every action you may run, by group, each with Run' }, spans: { m: 2, l: 4 }, shelf: 'orrery' },
};

/** Where a widget sits on Today: the stage across the top, the asks' column, or the column of instruments beside it. */
export type TodayPlace = 'top' | 'main' | 'side';

/** The hub's rule for Today (VAN-5057): the day at its large size is the stage; the asks and Sprout lead; the rest are instruments beside them. */
export function todayPlace(kind: WidgetKind, size: WidgetSize): TodayPlace {
  if (kind === 'day') return size === 'l' ? 'top' : 'side';
  return kind === 'asks' || kind === 'sprout' ? 'main' : 'side';
}

/** A size the kind offers: the one asked for when it offers it, else its size on Today, else its smallest. */
export const sizeOf = (kind: WidgetKind, size: WidgetSize | undefined): WidgetSize => (size && WIDGETS[kind].sizes.includes(size) ? size : (WIDGETS[kind].today ?? WIDGETS[kind].sizes[0]!));

/** How many columns a widget spans at a size. */
export const spanOf = (kind: WidgetKind, size: WidgetSize): Span => WIDGETS[kind].spans[sizeOf(kind, size)] ?? 1;

export const isWidgetKind = (k: string): k is WidgetKind => (WIDGET_KINDS as readonly string[]).includes(k);
export const isTodayKind = (k: string): k is TodayKind => (TODAY_KINDS as readonly string[]).includes(k);
