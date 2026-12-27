/**
 * Orchestrate as its page draws it (VAN-3180): three tabs, Plans, Work,
 * and Map, under one bar. Plans opens on one plan, or on what is at work
 * now; Work and Map draw the same rows (orchestrate-work-model.ts), as a
 * table and as a picture. What is in view lives in the address, so a page
 * is a link. Pure, so the app builds the same addresses.
 */
import type { MapMode } from '../tracking/scope-map.ts';
import type { NewPlan } from './work-bulk.ts';
import type { PlanPageModel } from './plan-page.ts';
import type { Lens, OrchestrateWork } from './orchestrate-work-model.ts';

export const TABS = ['plans', 'work', 'map'] as const;
export type Tab = (typeof TABS)[number];
export const TAB_WORD: Readonly<Record<Tab, string>> = { plans: 'Plans', work: 'Work', map: 'Map' };
/** What Plans opens in place of a plan: every builder at work. */
export const NOW = 'now';

/** What an address of the page names. */
export interface PageAt {
  readonly tab?: Tab;
  /** On Plans, the plan in view, or `now`; on Map, the tile whose card is open. */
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
}

const FIELDS = ['tab', 'at', 'in', 'program', 'view', 'query', 'lens', 'sort', 'group', 'cols'] as const;

/** An address of the page, keeping whose work it draws. */
export function pageHref(base: string, mode: MapMode, to: PageAt): string {
  const q = new URLSearchParams();
  if (mode !== 'mine' && !(mode === 'ours' && base !== '/orchestrate')) q.set('mode', mode);
  for (const f of FIELDS) if (to[f]) q.set(f, to[f]);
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
  /** While it runs: builders at it, and what of it waits on the reader. */
  readonly building: number;
  readonly you: number;
  /** One line under its name. */
  readonly says?: string;
  /** The place it falls in, by id. */
  readonly lane?: string;
  /** The day it ends or is likely done: what the map colors its work by. */
  readonly by?: string;
  /** The reader owns it. */
  readonly yours: boolean;
}

/** What Plans opens on when the address names nothing: the first plan that runs, else the first ready one, else who is at work. */
export const firstPlan = (plans: readonly PlanLine[]): string => (plans.find((x) => x.group === 'running') ?? plans.find((x) => x.group === 'ready'))?.key ?? NOW;

/** A piece of started work: one a builder is at, or a walk-in that waits. */
export interface AtWorkRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Who started it. */
  readonly by?: string;
  /** How long its builder has been at it, or whose move it is. */
  readonly says: string;
  /** No builder is at it now, so it takes no place under the limit. */
  readonly waits?: true;
  readonly type?: string;
  readonly size?: string;
}

/** The builders at work, by the plan that started them; last, the walk-ins: open work a person started outside a running plan. */
export interface AtWorkGroup {
  readonly plan?: { readonly key: string; readonly title: string };
  readonly rows: readonly AtWorkRow[];
  /** How many more started items wait than the rows hold. */
  readonly more?: number;
}

/** A view its person saved. */
export interface SavedView {
  readonly slug: string;
  readonly name: string;
  readonly query: string;
  /** How much it finds now. */
  readonly count?: number;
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
  /** The top of the tree above every place drawn. */
  readonly top?: { readonly id: string; readonly name: string };
  readonly folds: readonly PageFold[];
  /** The fold each place sits right under, by place id. */
  readonly foldOf: Readonly<Record<string, string>>;
  /** Builders at work in the house, and the most it lets run at once. */
  readonly house: { readonly at: number; readonly of?: number };
  readonly plans: readonly PlanLine[];
  /** The plan in view. */
  readonly plan?: PlanPageModel;
  /** Every builder at work, where that is in view. */
  readonly now?: readonly AtWorkGroup[];
  /** The open work: on Work and Map, and never read for Plans. */
  readonly work?: OrchestrateWork;
  readonly saved: readonly SavedView[];
  /** The lineup of the highest scope that steers, as item keys in order (VAN-3086); absent when none keeps one. */
  readonly lineup?: { readonly scope: string; readonly name: string; readonly keys: readonly string[] };
  /** The scope a lineup move writes to: the lineup's own, the program in view, else the top of the tree. */
  readonly steer?: string;
  /** The goals a filter may pick work toward. */
  readonly goals: readonly { readonly key: string; readonly title: string }[];
  /** The Plans list a new plan is made in. */
  readonly newPlan?: NewPlan;
  /** The reader leads no program and has no agent: the page is their own work alone. */
  readonly yours?: true;
}
