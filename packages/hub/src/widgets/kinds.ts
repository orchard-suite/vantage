/**
 * The widget registry's catalog (VAN-5058): every kind of widget the hub
 * draws, the sizes each offers, and what each size shows. A size is how
 * much a widget shows, never a height: its content sets how tall it is.
 * Today places each widget by the hub's own rule (`todayPlace`, VAN-5057);
 * a dashboard lets its person place them. A new kind is a line here, its
 * read (`read.ts`), and its draw in the app's registry. Pure: the hub's
 * reads and the app's draws both import it.
 */

export const WIDGET_SIZES = ['s', 'm', 'l'] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];

/** Each size as Customize says it. */
export const SIZE_WORD: Readonly<Record<WidgetSize, string>> = { s: 'Small', m: 'Medium', l: 'Large' };

/** Every kind, in the order Today reads them within a column. */
export const WIDGET_KINDS = ['day', 'asks', 'sprout', 'agents', 'goals', 'upkeep', 'shipped', 'programs'] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];

export interface WidgetInfo {
  readonly name: string;
  /** The sizes it offers, smallest first. */
  readonly sizes: readonly WidgetSize[];
  /** What each size it offers shows, as Customize says it. */
  readonly shows: Readonly<Partial<Record<WidgetSize, string>>>;
  /** Its size on Today for a person who never picked one. */
  readonly today: WidgetSize;
}

export const WIDGETS: Readonly<Record<WidgetKind, WidgetInfo>> = {
  day: { name: 'Your day', sizes: ['s', 'l'], shows: { s: 'Its counts and the meeting that just ended', l: 'The whole day to scale: talk, mail, work, asks, and agents' }, today: 'l' },
  asks: { name: 'Clear these first', sizes: ['m', 'l'], shows: { m: 'The next ask, answered in place, and 5 more', l: 'The next ask, answered in place, and 12 more' }, today: 'm' },
  sprout: { name: 'Ask Sprout', sizes: ['m'], shows: { m: 'Questions built from this page' }, today: 'm' },
  agents: { name: 'Your agents', sizes: ['s', 'm'], shows: { s: 'How many work now, and what stopped', m: 'Each run since yesterday' }, today: 'm' },
  goals: { name: 'Goals', sizes: ['s', 'm'], shows: { s: 'How many are behind pace', m: 'Each goal against its own pace' }, today: 'm' },
  upkeep: { name: 'Tidy up', sizes: ['s', 'm'], shows: { s: 'How much, in how many batches', m: 'Each batch, with its act' }, today: 'm' },
  shipped: { name: 'Shipped today', sizes: ['s', 'm'], shows: { s: 'How many, hour by hour', m: 'Each thing that shipped' }, today: 'm' },
  programs: { name: 'Your programs', sizes: ['s', 'm'], shows: { s: 'How many, and the one that needs you most', m: 'Each program with its health and its work' }, today: 'm' },
};

/** Where a widget sits on Today: the stage across the top, the asks' column, or the column of instruments beside it. */
export type TodayPlace = 'top' | 'main' | 'side';

/** The hub's rule for Today (VAN-5057): the day at its large size is the stage; the asks and Sprout lead; the rest are instruments beside them. */
export function todayPlace(kind: WidgetKind, size: WidgetSize): TodayPlace {
  if (kind === 'day') return size === 'l' ? 'top' : 'side';
  return kind === 'asks' || kind === 'sprout' ? 'main' : 'side';
}

/** A size the kind offers: the one asked for when it offers it, else its size on Today. */
export const sizeOf = (kind: WidgetKind, size: WidgetSize | undefined): WidgetSize => (size && WIDGETS[kind].sizes.includes(size) ? size : WIDGETS[kind].today);
