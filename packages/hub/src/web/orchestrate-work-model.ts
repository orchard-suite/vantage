/**
 * The work Orchestrate's map and its List draw (VAN-3180, VAN-5044 point 4):
 * one thin row for each open item, and one for each epic that holds some.
 * Both looks slice the same rows, so a tile and a group never count apart.
 * Pure, so the app reads the same words and types.
 */
import type { OpenGroup } from '@vantage/layout/groups';
import type { Lane } from '../desk/words.ts';
import type { BulkBar } from './work-bulk.ts';

/** Where the reader's own open work lives: Orchestrate's List. */
export const WORK_LIST = '/orchestrate?look=list';

/** What a tile and a row show: everything at once, or one thing. */
export const LENSES = ['everything', 'state', 'sitting', 'blocked', 'friction'] as const;
export type Lens = (typeof LENSES)[number];

/** Where a row stands: a group of the five, or set aside on the shelf. */
export type WorkState = OpenGroup | 'aside';

/** The state column an aside item is in reads as set aside, whatever its class. */
export interface WorkRow {
  readonly key: string;
  readonly title: string;
  readonly short?: string;
  /** Its own page. */
  readonly href: string;
  /** The place it falls in, by id; none for an ask no place drawn holds. */
  readonly lane?: string;
  /** Its kind, by address: what states and labels it may take. */
  readonly kind?: string;
  /** The epic it is a part of, by key. */
  readonly epic?: string;
  readonly state: WorkState;
  /** Someone started it, whether or not anyone is on it now. */
  readonly started?: true;
  /** What a person reads in place of Ready, Building, or Waiting: Shaping, or where its start stands. */
  readonly says?: string;
  readonly size?: string;
  readonly horizon?: string;
  /** The sprint it is planned in, by key. */
  readonly plan?: string;
  /** The open things it waits on, by key. */
  readonly waits?: readonly string[];
  /** How many open items wait on it. */
  readonly frees?: number;
  /** What it asks of the reader, and its place in their Inbox. */
  readonly ask?: Lane;
  readonly rank?: number;
  /** The day it last changed. */
  readonly moved?: string;
  /** Snags on it in the last WORK_SNAG_DAYS. */
  readonly snags?: number;
  /** An ask that is no open item of its own (a ruling, an approval, an epic's question): listed, and never counted as open work. */
  readonly off?: true;
  /** It just came free: what it waited on is done. */
  readonly freed?: true;
  /** Its agent stopped before it finished. */
  readonly stopped?: true;
  readonly due?: 'late' | 'soon';
  /** It sits in review with nobody on it. */
  readonly review?: true;
}

export interface WorkEpic {
  readonly key: string;
  /** Its short name where it has one. */
  readonly name: string;
  readonly title: string;
  readonly href: string;
  readonly lane: string;
  /** Whole days since something in it last shipped; none when nothing did. */
  readonly age?: number;
  readonly snags?: number;
}

/**
 * The open work of one tile that no row here draws, counted by where each
 * item lands: `<when> <state>` (whenId, and the five states) to how many.
 * At the all zoom the page sends these in place of rows, and a program's
 * rows load when it opens.
 */
export interface WorkSum {
  /** The tile: an epic's key, or a place's work in no epic (tileOf). */
  readonly tile: string;
  readonly lane: string;
  readonly n: Readonly<Record<string, number>>;
  /** Snags on its items in the last days the map adds up. */
  readonly snags?: number;
}

export interface OrchestrateWork {
  /** The rows in view: every row, or where `sums` come along, what waits on the reader and the place in view. */
  readonly rows: readonly WorkRow[];
  /** The rest of the open work, counted by tile: the page opened without it. */
  readonly sums?: readonly WorkSum[];
  /** Where sums come along: each epic whose open parts wait on another epic's, as [waits, waited on]. */
  readonly links?: readonly (readonly [string, string])[];
  readonly epics: readonly WorkEpic[];
  /** The epic of each thing waited on that is no row and no epic here: a part with open parts of its own, or one the filter hides. */
  readonly under?: Readonly<Record<string, string>>;
  /** What the picked rows of one kind may take: its states and its labels, by its address. */
  readonly kinds: Readonly<Record<string, Pick<BulkBar, 'states' | 'labels' | 'numeric'>>>;
  /** What waits on the reader, as the Inbox and its badge count it. */
  readonly asks: number;
  /** How many days of snags a tile adds up. */
  readonly days: number;
  /** The rows are the reader's own and what asks them alone: they lead no program and have no agent. */
  readonly yours?: true;
  /** The item query that narrows the rows, and what is wrong with it. */
  readonly filter?: { readonly query: string; readonly error?: string };
}

/** The epic a row is part of, or its place's work in no epic: what one tile of the map stands for. */
export const tileOf = (r: Pick<WorkRow, 'epic' | 'lane'>): string => r.epic ?? `${r.lane ?? ''}/loose`;

/** How a group of By when names a sprint, by its key. */
export const SPRINT = 's:';

/** When a row lands in By when, by the id of its group; `open` says whether a sprint is one the page draws. */
export function whenId(r: Pick<WorkRow, 'state' | 'stopped' | 'freed' | 'due' | 'plan' | 'started' | 'horizon'>, open: (sprint: string) => boolean): string {
  if (r.state === 'you') return 'you';
  if (r.stopped) return 'stopped';
  if (r.freed) return 'freed';
  if (r.due && r.state !== 'aside') return 'due';
  if (r.plan && open(r.plan)) return `${SPRINT}${r.plan}`;
  if (r.started || r.state === 'building') return 'started';
  if (r.state === 'aside') return 'aside';
  if (r.state === 'waiting') return 'waiting';
  return r.horizon === 'now' ? 'week' : r.horizon === 'next' ? 'next' : 'later';
}

/** A state a person reads as waiting on a review. */
export const REVIEW = /review|verif/i;
