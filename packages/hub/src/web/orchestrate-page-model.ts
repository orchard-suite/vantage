/**
 * Orchestrate as its page draws it (VAN-3180): three tabs, Plans, Work,
 * and Map, under one bar. Plans opens on what is at work now, or on the
 * plan its address names; Work and Map draw the same rows (orchestrate-work-model.ts), as a
 * table and as a picture. What is in view lives in the address, so a page
 * is a link. Pure, so the app builds the same addresses.
 */
import type { MapMode } from '../tracking/scope-map.ts';
import type { ViewDisplay } from '../prefs/display.ts';
import type { NewPlan } from './work-bulk.ts';
import type { PlanPageModel } from './plan-page.ts';
import type { Lens, OrchestrateWork } from './orchestrate-work-model.ts';

export const TABS = ['plans', 'work', 'map'] as const;
export type Tab = (typeof TABS)[number];
export const TAB_WORD: Readonly<Record<Tab, string>> = { plans: 'Plans', work: 'Work', map: 'Map' };
/** Every builder at work, in place of a plan: what Plans opens on when the address names nothing. */
export const NOW = 'now';

/** What an address of the page names. */
export interface PageAt {
  readonly tab?: Tab;
  /** On Plans, the plan in view, `now`, or a view to plan from; on Map, the tile whose card is open. */
  readonly at?: string;
  /** The epic the map looks inside. */
  readonly in?: string;
  /** The program the page is narrowed to, by its place's id. */
  readonly program?: string;
  /** A view that ships, or a saved one, by its slug. */
  readonly view?: string;
  readonly query?: string;
  readonly lens?: Lens;
  readonly sort?: string;
  readonly group?: string;
  readonly cols?: string;
  /** How tall the list's rows are. */
  readonly rows?: string;
  /** Everything a filter found, past the first screens of what is no open row. */
  readonly all?: string;
}

export const PAGE_FIELDS = ['tab', 'at', 'in', 'program', 'view', 'query', 'lens', 'sort', 'group', 'cols', 'rows', 'all'] as const;

/** An address of the page, keeping whose work it draws. */
export function pageHref(base: string, mode: MapMode, to: PageAt): string {
  const q = new URLSearchParams();
  if (mode !== 'mine' && !(mode === 'ours' && base !== '/orchestrate')) q.set('mode', mode);
  for (const f of PAGE_FIELDS) if (to[f]) q.set(f, to[f]);
  return q.size ? `${base}?${q.toString()}` : base;
}

/** A place the page draws: a program, or a space that serves none. */
export interface PageLane {
  readonly id: string;
  readonly name: string;
  readonly program: boolean;
  /** It keeps a roadmap, so it is read in epics. Any other place keeps plain lists, and is read in items. */
  readonly roadmap: boolean;
  /** Epics it finished in the last SHIPPED_DAYS; its items where it keeps no roadmap. */
  readonly shipped: number;
  /** Days since anyone touched its open work, when that passes its quiet line. */
  readonly quiet?: number;
}

/** A department or a team above the programs drawn. */
export interface PageFold {
  readonly id: string;
  readonly name: string;
  /** The scope's own kind word: department, team. */
  readonly kind: string;
  /** The fold above it, by id; none at the top. */
  readonly parent?: string;
}

export const PLAN_GROUPS = ['running', 'ready', 'finished', 'aside'] as const;
export type PlanGroup = (typeof PLAN_GROUPS)[number];
export const PLAN_GROUP_WORD: Readonly<Record<PlanGroup, string>> = { running: 'Running', ready: 'Ready to start', finished: 'Finished', aside: 'Put away' };

/** A plan as the list on the left says it. */
export interface PlanLine {
  readonly key: string;
  readonly title: string;
  /** Its own page. */
  readonly href: string;
  readonly group: PlanGroup;
  /** Items in it that count, how many shipped, and how many are open. */
  readonly items: number;
  readonly shipped: number;
  readonly open: number;
  /** While it runs: what is started in it, how much of that a builder is at now, and what of it waits on the reader. */
  readonly building: number;
  readonly working: number;
  readonly you: number;
  /** How many things outside it need the reader before its work goes on: work nobody started, or an ask of theirs. */
  readonly outside?: number;
  /** One line under its name. */
  readonly says?: string;
  /** That line asks the reader for something: their review of it waits. */
  readonly asks?: true;
  /** The place it falls in, by id. */
  readonly lane?: string;
  /** The day it ends or is likely done: what the map colors its work by. */
  readonly by?: string;
  /** The reader owns it. */
  readonly yours: boolean;
}

/** A piece of started work: one a builder is at, one that needs the reader, or one that waits. */
export interface AtWorkRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Who started it. */
  readonly by?: string;
  /** How long its builder has been at it, since when its question waits, what it starts after, or whose move it is. */
  readonly says: string;
  /** It starts by itself once other work ends. */
  readonly next?: true;
  /** The question that stops it, in its own few words. */
  readonly asks?: string;
  /** The agent's run that asked it, whose panel holds the question; without one the item's own page does. */
  readonly run?: string;
  /** The running plan it is in. */
  readonly plan?: string;
  /** Nobody started it, and started work waits for it: the plan it sits in that does not run, or that it was set aside. */
  readonly idle?: { readonly plan?: string; readonly aside?: true };
  /** Its agent is open in an app on a computer, and waits there for the answer. */
  readonly waits?: string;
  /** How much started work waits for it. */
  readonly frees?: number;
  /** What it holds up: a running plan by name, or the started item. */
  readonly holds?: string;
  /** Where a press puts it: into the running plan it holds up, with the unstarted work between, each before the item that waits. */
  readonly add?: { readonly plan: string; readonly title: string; readonly keys: readonly string[]; readonly before: string };
  /** A press starts it, where what it holds up is in no plan of the reader's. */
  readonly start?: true;
  readonly type?: string;
  readonly size?: string;
}

/** Builders at work, by the plan their work is in; last, the walk-ins, which a person started outside a plan. */
export interface AtWorkGroup {
  readonly plan?: { readonly key: string; readonly title: string };
  readonly rows: readonly AtWorkRow[];
}

/** Started work no builder is at, so none of it takes a place under the limit. */
export interface Stopped {
  readonly rows: readonly AtWorkRow[];
  /** How many more there are than the rows hold. */
  readonly more?: number;
}

/** A running plan's waiting work: how much, and what it is behind, the one that holds the most first. */
export interface WaitingPlan {
  readonly key: string;
  readonly title: string;
  readonly n: number;
  readonly behind?: readonly { readonly key: string; readonly href: string; readonly n: number }[];
}

/** An epic no plan holds that may start whole, for builders with nothing to do. */
export interface FreeEpic {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** The program or space it is in, by name. */
  readonly place: string;
  readonly parts: number;
  readonly behind: number;
}

/** Nobody builds anything while work is ready: how many builders are free, where a limit says, and what is first for them. */
export interface Idle {
  readonly free?: number;
  readonly plan?: { readonly title: string; readonly href: string; readonly open: number };
  readonly epic?: FreeEpic;
}

/** At work now: only builders at work are in `at`, so its rows and the free places add up to the limit. */
export interface AtWorkNow {
  readonly at: readonly AtWorkGroup[];
  /** What stops until the reader acts, in a plan or not. */
  readonly you: Stopped;
  /** The rest: walk-ins as rows, and a running plan's as a count, since its own page holds them. */
  readonly waiting: Stopped & { readonly plans: readonly WaitingPlan[] };
  /** The epic in no plan to start next, while builders are free. */
  readonly epic?: FreeEpic;
}

/** A view its person saved. */
export interface SavedView {
  readonly slug: string;
  readonly name: string;
  readonly query: string;
  /** How much it finds now. */
  readonly count?: number;
  /** It is shown in Plans, to plan a batch from. */
  readonly plans?: true;
  /** The space it is shared in, by slug. */
  readonly space?: string;
  /** Another person saved it and shared it: the reader opens it, and changes nothing of it. */
  readonly theirs?: true;
}

/** Where the choices a person makes of how a list is drawn are kept, and what is kept there, by the view's id. */
export interface Kept {
  /** The list's own name among the places that keep a display; a view's is this, an `@`, and its id. */
  readonly place: string;
  readonly mine: Readonly<Record<string, ViewDisplay>>;
  /** What its space set for everyone; none where the list is a person's own. */
  readonly shared: Readonly<Record<string, ViewDisplay>>;
}

/** The space whose own Work page a list is. */
export interface ListSpace {
  readonly name: string;
  /** Where the reader sets how a view opens for everyone; absent where they may not. */
  readonly sharedApi?: string;
  /** The place opens on its board unless its address names a view of the list. */
  readonly board?: true;
}

/** A saved view as an address names it on Plans, and one the hub keeps for each program: its ready work of high priority in no plan. */
export const viewAt = (slug: string): string => `view:${slug}`;
export const highAt = (lane: string): string => `${HIGH}${lane}`;
const HIGH = 'high:';
/** The view an address names: a saved one by its slug, or a program's high priority work by the program's id. */
export function viewOf(at: string | undefined): { readonly slug?: string; readonly high?: string } | undefined {
  if (at?.startsWith('view:')) return { slug: at.slice('view:'.length) };
  return at?.startsWith(HIGH) ? { high: at.slice(HIGH.length) } : undefined;
}
/** The query behind a program's high priority view, as Work opens it. */
export const HIGH_QUERY = 'priority: highest,high start: ready plan: none';
export const highName = (program: string): string => `High priority in ${program}`;

/** A view as the list in Plans says it: how many its next batch holds, of how many no plan holds. */
export interface PlanView {
  readonly at: string;
  readonly name: string;
  readonly n: number;
  readonly says: string;
}

/** A view in view on Plans: the next batch of it, in its own order. */
export interface ViewBatch {
  readonly at: string;
  readonly name: string;
  /** The reader's own saved view, by its slug: they may change it, or hide it from Plans. */
  readonly slug?: string;
  /** The space it is shared in, by slug. */
  readonly space?: string;
  readonly query: string;
  /** How much it finds that no plan holds. */
  readonly total: number;
  /** Its order, in words: oldest first. */
  readonly order?: string;
  readonly rows: readonly BatchRow[];
}
export interface BatchRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly type?: string;
  readonly size?: string;
  /** The open work it waits on, by key; none for one that can start now. */
  readonly waits?: readonly string[];
}

export interface OrchestratePage extends PageAt {
  readonly tab: Tab;
  readonly mode: MapMode;
  /** The page's own path, which every address starts from. */
  readonly base: string;
  /** The space whose Orchestrate this is, by slug: the reader's own for theirs. */
  readonly space: string;
  readonly lens: Lens;
  readonly lanes: readonly PageLane[];
  /** The top of the tree above every place drawn, for a reader who steers it: they set how many builders work at once. */
  readonly top?: { readonly id: string; readonly name: string };
  readonly folds: readonly PageFold[];
  /** The fold each place sits right under, by place id. */
  readonly foldOf: Readonly<Record<string, string>>;
  /** Builders at work in the house, and the most it lets run at once. */
  readonly house: { readonly at: number; readonly of?: number; /** Started work that stops until the reader acts; read for the Plans tab. */ readonly you?: number };
  readonly plans: readonly PlanLine[];
  /** The views a plan is made from: the reader's own, then the hub's for each program that has such work. Read on Plans alone. */
  readonly views: readonly PlanView[];
  /** The view in view. */
  readonly batch?: ViewBatch;
  /** The plan in view. */
  readonly plan?: PlanPageModel;
  /** Every builder at work, where that is in view. */
  readonly now?: AtWorkNow;
  /** The open work: on Work and Map, and never read for Plans. */
  readonly work?: OrchestrateWork;
  readonly saved: readonly SavedView[];
  readonly kept: Kept;
  /** The list is a space's own Work page. */
  readonly of?: ListSpace;
  /** The lineup of the highest scope that steers, as item keys in order (VAN-3086); absent when none keeps one. */
  readonly lineup?: { readonly scope: string; readonly name: string; readonly keys: readonly string[] };
  /** With every place in view, the lineup of each place that `lineup` does not steer, by its id: the one it has when it is opened. */
  readonly lineups?: Readonly<Record<string, readonly string[]>>;
  /** The scope a lineup move writes to: the lineup's own, the program in view, else the top of the tree. */
  readonly steer?: string;
  /** The goals a filter may pick work toward. */
  readonly goals: readonly { readonly key: string; readonly title: string }[];
  /** The Plans list a new plan is made in. */
  readonly newPlan?: NewPlan;
  /** The reader leads no program and has no agent: the page is their own work alone. */
  readonly yours?: true;
}
