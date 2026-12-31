/**
 * The widget registry's catalog (VAN-5058): every kind of widget the hub
 * draws, the sizes each offers, and what each size shows. A size is how
 * much a widget shows, never a height: its content sets how tall it is.
 * Today places each widget by the hub's own rule (`todayPlace`, VAN-5057);
 * a dashboard lets its person place them, each in order across a grid of
 * columns, as wide as its size spans. A kind that points at one thing (an
 * item, a program, an Orrery query or action) goes only on a dashboard,
 * never on Today (VAN-5059 point 5), and so does the list of Orrery actions
 * a person may run (VAN-5058 point 8). A space's kinds (VAN-5059 point
 * 12) are the parts of its Overview: each shows one space, the one it
 * names, or with no name the space whose dashboard holds it. A new kind is
 * a line here, its read (`read.ts`), and its draw in the app's registry.
 * Pure: the hub's reads and the app's draws both import it.
 */

import type { IconName } from '../web/icons.ts';

export const WIDGET_SIZES = ['s', 'm', 'l'] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];

/** Each size as Customize says it. */
export const SIZE_WORD: Readonly<Record<WidgetSize, string>> = { s: 'Small', m: 'Medium', l: 'Large' };

/** The kinds Today shows, in the order it reads them within a column. */
export const TODAY_KINDS = ['sprout', 'day', 'asks', 'journal', 'agents', 'delivered', 'goals', 'upkeep', 'shipped', 'programs'] as const;
/** The parts of a space's Overview, in the order the hub lays them out. */
export const SPACE_KINDS = ['space-health', 'space-moves', 'space-pulse', 'space-work', 'space-orders', 'space-goals', 'space-incoming', 'space-decided', 'space-lead', 'space-next', 'space-under', 'space-agents', 'space-docs', 'space-start'] as const;
/** Every kind: Today's, then those only a dashboard holds. */
export const WIDGET_KINDS = [...TODAY_KINDS, 'runs', 'panel', 'section', 'item', 'program', 'orrery', 'report', 'action', 'actions', 'analytics', ...SPACE_KINDS] as const;
export type WidgetKind = (typeof WIDGET_KINDS)[number];
export type TodayKind = (typeof TODAY_KINDS)[number];
export type SpaceKind = (typeof SPACE_KINDS)[number];

/** What a kind that points at one thing names in its `ref`: an item's key, a program's scope id, an Orrery saved query's id, an Orrery action's id, or a space's slug. */
export type WidgetRef = 'item' | 'program' | 'orrery' | 'report' | 'action' | 'space' | 'analytics';

/** How the gallery asks which thing a pointing kind shows, and what it says when there is none to pick. */
export const REF_WORDS: Readonly<Record<WidgetRef, { readonly ask: string; readonly none: string }>> = {
  item: { ask: 'Its key', none: '' },
  program: { ask: 'Which program', none: 'This hub has no program yet.' },
  orrery: { ask: 'Which saved query', none: 'You have no saved query in Orrery you may open.' },
  report: { ask: 'Which report', none: 'Orrery has no report you may read.' },
  action: { ask: 'Which action', none: 'Orrery has no action you may run.' },
  space: { ask: 'Which space', none: 'You belong to no space yet.' },
  analytics: { ask: 'Which number', none: '' },
};

/** The shelves a dashboard's gallery lists the kinds on, in order. */
export const SHELVES = [
  { id: 'build', title: 'Build your own' },
  { id: 'space', title: 'A space' },
  { id: 'one', title: 'One thing' },
  { id: 'orrery', title: 'From Orrery' },
  { id: 'today', title: 'Yours, as Today shows them' },
] as const;
export type Shelf = (typeof SHELVES)[number]['id'];

/** How many of a dashboard's columns a widget spans at each size (VAN-5072: twelve, so a panel sits a quarter, a third, a half, two thirds, three quarters, or full); a narrower page caps it at the columns it has. */
export const COLUMNS = 12;
export type Span = 3 | 4 | 6 | 8 | 9 | 12;

/**
 * What a person must have for a kind to apply to them (VAN-5066): nothing,
 * an agent, work they hold or held, a program they lead, or a goal they may
 * see. Today leaves out a kind that does not apply, unless the person shows it.
 */
export const NEEDS = ['always', 'agents', 'work', 'programs', 'goals'] as const;
export type Need = (typeof NEEDS)[number];

export interface WidgetInfo {
  readonly name: string;
  /** What a person must have for it to apply to them; its empty words are in `empty.ts`. */
  readonly need: Need;
  readonly icon: IconName;
  /** The sizes it offers, smallest first. */
  readonly sizes: readonly WidgetSize[];
  /** What each size it offers shows, as Customize says it. */
  readonly shows: Readonly<Partial<Record<WidgetSize, string>>>;
  /** How many of a dashboard's columns each size it offers spans. */
  readonly spans: Readonly<Partial<Record<WidgetSize, Span>>>;
  /** Its size on Today for a person who never picked one, and on a dashboard when it is added; absent, its smallest. */
  readonly today?: WidgetSize;
  /** What the kind points at, for a kind that shows one thing. */
  readonly ref?: WidgetRef;
  /** With no `ref`, it shows the space whose dashboard holds it. */
  readonly here?: true;
  /** The gallery's shelf it is listed on. */
  readonly shelf: Shelf;
  /** It leads its board, as the asks lead Today: a board that holds it sets it in a column of its own and the rest in a column beside it. */
  readonly lead?: true;
}

export const WIDGETS: Readonly<Record<WidgetKind, WidgetInfo>> = {
  day: { name: 'Your day', need: 'always', icon: 'clock', sizes: ['s', 'l'], shows: { s: 'Its counts and the meeting that just ended', l: 'The whole day to scale: talk, mail, work, asks, and agents' }, spans: { s: 3, l: 12 }, today: 'l', shelf: 'today' },
  asks: { name: 'Clear these first', need: 'always', icon: 'inbox', sizes: ['m', 'l'], shows: { m: 'The next ask, answered in place, and 5 more', l: 'The next ask, answered in place, and 12 more' }, spans: { m: 6, l: 9 }, today: 'm', shelf: 'today' },
  sprout: { name: 'Chief of staff', need: 'always', icon: 'briefcase', sizes: ['m'], shows: { m: 'What it is doing, its news, and a button for the time of day' }, spans: { m: 6 }, today: 'm', shelf: 'today' },
  journal: { name: 'Your journal', need: 'always', icon: 'clock', sizes: ['s', 'm'], shows: { s: 'How many subjects today, and when it was last written', m: "Today's subjects, each opening the day" }, spans: { s: 3, m: 6 }, today: 'm', shelf: 'today' },
  agents: { name: 'Your agents', need: 'agents', icon: 'bot', sizes: ['s', 'm'], shows: { s: 'How many work now, and what stopped', m: 'Each run since yesterday' }, spans: { s: 3, m: 6 }, today: 'm', shelf: 'today' },
  delivered: { name: 'Delivered', need: 'agents', icon: 'page', sizes: ['s', 'm'], shows: { s: 'How many today, and the newest', m: 'Each thing your jobs made today' }, spans: { s: 3, m: 6 }, today: 'm', shelf: 'today' },
  goals: { name: 'Goals', need: 'goals', icon: 'target', sizes: ['s', 'm'], shows: { s: 'How many are behind pace', m: 'Each goal against its own pace' }, spans: { s: 3, m: 6 }, today: 'm', shelf: 'today' },
  upkeep: { name: 'Tidy up', need: 'work', icon: 'wrench', sizes: ['s', 'm'], shows: { s: 'How much, in how many batches', m: 'Each batch, with its act' }, spans: { s: 3, m: 6 }, today: 'm', shelf: 'today' },
  shipped: { name: 'Shipped today', need: 'work', icon: 'check', sizes: ['s', 'm'], shows: { s: 'How many, hour by hour', m: 'Each thing that shipped' }, spans: { s: 3, m: 6 }, today: 'm', shelf: 'today' },
  programs: { name: 'Your programs', need: 'programs', icon: 'program', sizes: ['s', 'm'], shows: { s: 'How many, and the one that needs you most', m: 'Each program with its health and why' }, spans: { s: 3, m: 6 }, today: 'm', shelf: 'today' },
  runs: { name: 'Runs today', need: 'agents', icon: 'bot', sizes: ['m', 'l'], shows: { m: "Your agents' runs today on one lane, as Today and Builders draw them", l: "Your agents' runs today on one lane, across the page" }, spans: { m: 6, l: 12 }, shelf: 'today' },
  panel: { name: 'Panel', need: 'always', icon: 'chart', sizes: ['m'], shows: { m: 'Any source, drawn as a chart, a grid, a table, or a number' }, spans: { m: 6 }, shelf: 'build' },
  section: { name: 'Section', need: 'always', icon: 'list', sizes: ['l'], shows: { l: 'A heading over the widgets under it, which folds them away' }, spans: { l: 12 }, shelf: 'build' },
  item: { name: 'Item', need: 'always', icon: 'flag', sizes: ['s', 'm'], shows: { s: 'Where it stands and whose move it is', m: 'Its Done when, line by line' }, spans: { s: 3, m: 6 }, ref: 'item', shelf: 'one' },
  program: { name: 'Program', need: 'always', icon: 'program', sizes: ['s', 'm'], shows: { s: 'Its health and why', m: 'Its health and its work' }, spans: { s: 3, m: 6 }, ref: 'program', shelf: 'one' },
  orrery: { name: 'Orrery query', need: 'always', icon: 'table', sizes: ['s', 'm', 'l'], shows: { s: "Its first row's numbers, large, each with its light", m: 'Its first 8 rows, as Orrery shows them to you', l: 'A line over time with its budget, where it has dates; else its first 25 rows' }, spans: { s: 4, m: 6, l: 12 }, today: 'm', ref: 'orrery', shelf: 'orrery' },
  report: { name: 'Orrery report', need: 'always', icon: 'page', sizes: ['s', 'm', 'l'], shows: { s: "Its newest edition's headline numbers", m: 'Its newest editions, each opening in Orrery', l: 'Its two newest editions side by side' }, spans: { s: 4, m: 6, l: 12 }, ref: 'report', shelf: 'orrery' },
  analytics: { name: 'Analytics number', need: 'always', icon: 'chart', sizes: ['s'], shows: { s: "One of this week's numbers from Analytics, with how it moved" }, spans: { s: 3 }, ref: 'analytics', shelf: 'one' },
  action: { name: 'Orrery action', need: 'always', icon: 'play', sizes: ['s', 'm'], shows: { s: 'Its name, its last run, and Run', m: 'What it does, its last run, and Run' }, spans: { s: 3, m: 6 }, ref: 'action', shelf: 'orrery' },
  actions: { name: 'Orrery actions', need: 'always', icon: 'grid', sizes: ['m', 'l'], shows: { m: 'The first 6 actions you may run, each with Run', l: 'Every action you may run, by group, each with Run' }, spans: { m: 6, l: 12 }, shelf: 'orrery' },
  'space-health': { name: 'How it is going', need: 'always', icon: 'chart', sizes: ['m', 'l'], shows: { m: 'Its health word and story', l: 'Its health word and story, who said so, and the owner\'s change' }, spans: { m: 6, l: 12 }, ref: 'space', here: true, shelf: 'space' },
  'space-moves': { name: 'Next moves', need: 'always', icon: 'flag', sizes: ['l'], shows: { l: 'Every move that gets it going, ranked: the first, then what to unstick, decide, and tidy, each with its act' }, spans: { l: 8 }, ref: 'space', here: true, shelf: 'space', lead: true },
  'space-pulse': { name: 'Two weeks', need: 'always', icon: 'chart', sizes: ['s'], shows: { s: 'What shipped, how long it took, what builds, and what came in and was decided' }, spans: { s: 4 }, ref: 'space', here: true, shelf: 'space' },
  'space-under': { name: 'Under it', need: 'always', icon: 'program', sizes: ['s'], shows: { s: 'Each program or department under it, worst first, with its health and why' }, spans: { s: 4 }, ref: 'space', here: true, shelf: 'space' },
  'space-work': { name: 'Its work', need: 'always', icon: 'board', sizes: ['s', 'l'], shows: { s: 'How much moves, split by where it stands', l: 'Its work by where it is, each with its share' }, spans: { s: 4, l: 12 }, ref: 'space', here: true, shelf: 'space' },
  'space-goals': { name: 'Its goals', need: 'always', icon: 'target', sizes: ['s', 'm', 'l'], shows: { s: 'The 5 goals furthest behind, each against its own pace', m: 'The 4 goals furthest behind their own pace', l: 'Every goal for the year against its own pace' }, spans: { s: 4, m: 6, l: 12 }, ref: 'space', here: true, shelf: 'space' },
  'space-decided': { name: 'Decided lately', need: 'always', icon: 'record', sizes: ['s', 'm', 'l'], shows: { s: 'The 3 newest accepted this week, or lately when none was', m: 'The 4 newest records accepted this week', l: 'Every record accepted this week' }, spans: { s: 4, m: 6, l: 12 }, ref: 'space', here: true, shelf: 'space' },
  'space-incoming': { name: 'Incoming', need: 'always', icon: 'inbox', sizes: ['s', 'm'], shows: { s: 'The 3 newest items filed this week, with who filed each', m: 'The 6 newest items filed this week, with who filed each' }, spans: { s: 4, m: 6 }, ref: 'space', here: true, shelf: 'space' },
  'space-lead': { name: 'How long work takes', need: 'always', icon: 'clock', sizes: ['s'], shows: { s: 'How many days work takes from filed to shipped, over the last 30 days and the 30 before' }, spans: { s: 4 }, ref: 'space', here: true, shelf: 'space' },
  'space-next': { name: 'Next', need: 'always', icon: 'list', sizes: ['s', 'm', 'l'], shows: { s: 'The lineup: each epic Now and Next, and how many have no horizon', m: 'The first 5 waiting to be picked up, in order, and the work stuck in review', l: 'Every item waiting to be picked up, in order, and the work stuck in review' }, spans: { s: 4, m: 6, l: 12 }, ref: 'space', here: true, shelf: 'space' },
  'space-agents': { name: 'Agents on it', need: 'always', icon: 'bot', sizes: ['m', 'l'], shows: { m: 'The 4 newest agent runs on its work since last night', l: 'Every agent run on its work since last night' }, spans: { m: 6, l: 12 }, ref: 'space', here: true, shelf: 'space' },
  // The id saved layouts hold from before VAN-3211; it shows started work.
  'space-orders': { name: 'In motion', need: 'always', icon: 'send', sizes: ['s', 'm', 'l'], shows: { s: 'The 3 newest items started here, each with where it stands', m: 'The 3 newest items started here, with whose move it is', l: 'Every open item started here, with whose move it is' }, spans: { s: 4, m: 6, l: 12 }, ref: 'space', here: true, shelf: 'space' },
  'space-start': { name: 'Start something new', need: 'always', icon: 'plus', sizes: ['l'], shows: { l: 'The ways to start something new here: file work, shape an epic, write a decision or a doc' }, spans: { l: 12 }, ref: 'space', here: true, shelf: 'space' },
  'space-docs': { name: 'Docs', need: 'always', icon: 'page', sizes: ['s', 'm', 'l'], shows: { s: 'How many docs and records it keeps, its standard, and how much of its systems is documented', m: 'Its 4 newest documents, and how much of its systems is documented', l: 'Its 6 newest documents, side by side, and how much of its systems is documented' }, spans: { s: 4, m: 6, l: 12 }, ref: 'space', here: true, shelf: 'space' },
};

/** Where a widget sits on Today: the stage across the top, the asks' column, or the column of instruments beside it. */
export type TodayPlace = 'top' | 'main' | 'side';

/** The hub's rule for Today (VAN-5057): the day at its large size is the stage; the asks lead; the chief of staff heads the column of instruments beside them. */
export function todayPlace(kind: WidgetKind, size: WidgetSize): TodayPlace {
  if (kind === 'day') return size === 'l' ? 'top' : 'side';
  return kind === 'asks' ? 'main' : 'side';
}

/** A size the kind offers: the one asked for when it offers it, else its size on Today, else its smallest. */
export const sizeOf = (kind: WidgetKind, size: WidgetSize | undefined): WidgetSize => (size && WIDGETS[kind].sizes.includes(size) ? size : (WIDGETS[kind].today ?? WIDGETS[kind].sizes[0]!));

/** How many columns a widget spans at a size. */
export const spanOf = (kind: WidgetKind, size: WidgetSize): Span => WIDGETS[kind].spans[sizeOf(kind, size)] ?? 3;

export const isWidgetKind = (k: string): k is WidgetKind => (WIDGET_KINDS as readonly string[]).includes(k);
export const isTodayKind = (k: string): k is TodayKind => (TODAY_KINDS as readonly string[]).includes(k);
export const isSpaceKind = (k: string): k is SpaceKind => (SPACE_KINDS as readonly string[]).includes(k);
