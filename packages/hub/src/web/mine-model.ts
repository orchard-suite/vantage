/**
 * My work's model (VAN-5044 point 4): what is coming for the reader, laid
 * out in columns by a lens each person keeps (`mine.lens`). By when: Now,
 * This week, Next, and Later, from each item's state and its horizon. By
 * whose move: the reader's, their agents', someone else's, and nobody's
 * yet. By program: a column for each program the work serves. Work that
 * sits in review rises as one cluster, and Later says what its pile
 * lacks. Pure, so the page in the browser draws it.
 */
import type { OrdersView } from './orders-model.ts';
import type { MineList } from './mine-list.ts';
import type { BulkBar, FilterBar } from './work-bulk.ts';
import type { DeskRow } from '../desk/queue.ts';
import type { Row } from '../tracking/read.ts';
import type { TodayGoals } from './today-model.ts';
import { lookOf } from './desk-model.ts';

import type { MineLens } from '../prefs/mine.ts';

/** A state a person reads as waiting on a review. */
export const REVIEW = /review|verif/i;

export interface MineRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  /** Where it lives, as a person reads it. */
  readonly where: string;
  /** Its state in words, or what it asks. */
  readonly state: string;
  readonly size?: string;
  /** How it stands: an ask of the reader's, an agent at work on it, an agent stopped on it, or in review. */
  readonly tone?: 'ask' | 'agent' | 'stopped' | 'review';
  readonly cls: Row['class'];
  /** The agent on it, or else the first person who holds it. */
  readonly agent?: string;
  readonly holder?: string;
}

export interface MineGroup {
  readonly title: string;
  readonly n: number;
  readonly rows: readonly MineRow[];
}

/** Work that sits in review, risen as one: how many, which, and the one act that reviews them. */
export interface MineCluster {
  readonly n: number;
  readonly keys: readonly string[];
  readonly rows: readonly MineRow[];
  /** What Review them as a set hands Sprout. */
  readonly ask: string;
}

/** Later's pile: how big it is, what its newest lack, where they sit, and how long it lasts at the reader's pace. */
export interface MinePile {
  readonly total: number;
  /** How many of the newest the counts read. */
  readonly sample: number;
  readonly lacks: { readonly size: number; readonly area: number; readonly horizon: number };
  readonly by: readonly { readonly name: string; readonly n: number }[];
  readonly perWeek: number;
  /** What Sort them with Sprout hands Sprout. */
  readonly ask: string;
  /** The rows of it the reader's newest open work holds. */
  readonly rows: readonly MineRow[];
}

export interface MineColumn {
  readonly id: string;
  readonly title: string;
  readonly n: number;
  readonly hint: string;
  readonly groups: readonly MineGroup[];
  readonly cluster?: MineCluster;
  readonly pile?: MinePile;
}

export interface MineModel {
  readonly lens: MineLens;
  /** The reader's orders across every program, one row each (VAN-5049 point 17). */
  readonly orders: OrdersView;
  readonly goals: TodayGoals;
  /** The work as one list, grouped by the lens, with the cards over it. */
  readonly list: MineList;
  /** The query bar over the list: an item query that narrows it. */
  readonly filter: FilterBar;
  /** The bar of acts on picked rows: Owner, and Plan with the reader's own open plans and a new one in their space. */
  readonly bulk: BulkBar;
}

/** What My work reads: the reader's asks and upkeep, their agents' work, and their open work with Later's pile. */
export interface MineInput {
  readonly asks: readonly DeskRow[];
  readonly freed: readonly DeskRow[];
  readonly running: readonly Row[];
  readonly stopped: readonly Row[];
  readonly due: readonly Row[];
  /** Open items the reader owns or holds, newest first. */
  readonly open: readonly Row[];
  /** The reader's addresses, to tell their own holds from others'. */
  readonly me: readonly string[];
  /** The program a workspace's work serves, by its slug, as a person reads it. */
  readonly programOf: (workspace: string) => string;
  readonly pile: Omit<MinePile, 'ask' | 'rows'>;
}

const href = (r: Row): string => `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`;
/** A size as the column's chip shows it: a word size by its first letter, a short one as it stands. */
const SHORT: Readonly<Record<string, string>> = { small: 'S', medium: 'M', large: 'L' };
const sizeOf = (r: Row): string | undefined => (typeof r.labels['size'] === 'string' ? (SHORT[r.labels['size']] ?? r.labels['size']) : undefined);
const horizonOf = (r: Row): string | undefined => (typeof r.labels['horizon'] === 'string' ? r.labels['horizon'] : undefined);

/** A state's id as a word a person reads: `doing` as Doing, `in-review` as In review. */
const stateWord = (id: string): string => (id.charAt(0).toUpperCase() + id.slice(1)).replace(/[-_]/g, ' ');

function rowOf(r: Row, i: Pick<MineInput, 'programOf'>, tone?: MineRow['tone'], state?: string): MineRow {
  const size = sizeOf(r);
  const holder = r.holders[0];
  return { key: r.key, title: r.title, href: href(r), where: i.programOf(r.workspace), state: state ?? stateWord(r.state), cls: r.class, ...(size ? { size } : {}), ...(tone ? { tone } : {}), ...(r.agent ? { agent: r.agent } : holder ? { holder } : {}) };
}

function askOf(r: DeskRow): MineRow {
  // The row opens what the ask is about, so the peek draws it with its question; a challenge's key is a search, so it opens the challenge.
  return { key: r.key, title: r.title, href: r.keyHref.startsWith('/?') ? r.href : r.keyHref, where: r.space ?? r.where, state: lookOf(r).word, tone: 'ask', cls: 'in-progress' };
}

function freedOf(r: DeskRow): MineRow {
  return { key: r.key, title: r.title, href: r.keyHref ?? r.href, where: r.space ?? r.where, state: r.weight.frees ? `frees ${r.weight.frees}` : 'free to start', cls: 'not-started' };
}

const group = (title: string, rows: readonly MineRow[]): MineGroup[] => (rows.length ? [{ title, n: rows.length, rows }] : []);

const count = (groups: readonly MineGroup[], cluster?: MineCluster): number => groups.reduce((n, g) => n + g.n, 0) + (cluster?.n ?? 0);

/** Each item once: the keys an earlier group took are left out of a later one. `fresh` looks without taking. */
interface Taker {
  (rows: readonly MineRow[]): MineRow[];
  fresh(rows: readonly MineRow[]): MineRow[];
}

function taker(): Taker {
  const seen = new Set<string>();
  const fresh = (rows: readonly MineRow[]): MineRow[] => rows.filter((r) => !seen.has(r.key));
  const take = (rows: readonly MineRow[]): MineRow[] =>
    fresh(rows).filter((r) => {
      if (seen.has(r.key)) return false;
      seen.add(r.key);
      return true;
    });
  return Object.assign(take, { fresh });
}

function pileOf(i: MineInput, rows: readonly MineRow[]): MinePile {
  const p = i.pile;
  const ask = `${p.total} items of mine are not started and do not say when. Help me sort them: which come next, which come later, and which to drop.`;
  return { ...p, ask, rows };
}

/** Two or more rows in review, not yet in an earlier group, as one cluster; it takes them, and one alone stays for its group to list. */
function clusterOf(rows: readonly MineRow[], take: Taker): MineCluster | undefined {
  if (take.fresh(rows).length < 2) return undefined;
  rows = take(rows);
  const keys = rows.map((r) => r.key);
  return { n: rows.length, keys, rows, ask: `Review these ${rows.length} items with me as a set: ${keys.join(', ')}. What does each need to pass?` };
}

/** By when: Now (asks, agents, work in flight), This week (freed, stopped, due, ready now), Next, and Later. */
function byWhen(i: MineInput): MineColumn[] {
  const take = taker();
  const running = new Set(i.running.map((r) => r.key));
  const flight = i.open.filter((r) => r.class === 'in-progress' && !running.has(r.key));
  // Review first: work in review rises as one cluster even where it also asks the reader.
  const cluster = clusterOf(flight.filter((r) => REVIEW.test(r.state)).map((r) => rowOf(r, i, 'review')), take);
  const asks = group('Needs you', take(i.asks.map(askOf)));
  const agents = group('Your agents', take(i.running.map((r) => rowOf(r, i, 'agent', r.agent ? `${r.agent} working` : 'agent working'))));
  const now = [...asks, ...agents, ...group('In flight', take(flight.map((r) => rowOf(r, i, REVIEW.test(r.state) ? 'review' : undefined))))];
  const notStarted = i.open.filter((r) => r.class === 'not-started');
  const week = [...group('Freed this week', take(i.freed.map(freedOf))), ...group('Stopped before it finished', take(i.stopped.map((r) => rowOf(r, i, 'stopped', r.agent ? `${r.agent} stopped` : 'stopped')))), ...group('Due soon', take(i.due.map((r) => rowOf(r, i, undefined, r.due?.overdue ? 'overdue' : 'due soon')))), ...group('Ready now', take(notStarted.filter((r) => horizonOf(r) === 'now').map((r) => rowOf(r, i))))];
  const next = group('Next', take(notStarted.filter((r) => horizonOf(r) === 'next').map((r) => rowOf(r, i))));
  const later = take(notStarted.map((r) => rowOf(r, i)));
  return [
    { id: 'now', title: 'Now', n: count(now, cluster), hint: 'needs you, or moving', groups: now, ...(cluster ? { cluster } : {}) },
    { id: 'week', title: 'This week', n: count(week), hint: 'ready to start', groups: week },
    { id: 'next', title: 'Next', n: count(next), hint: 'up next', groups: next },
    { id: 'later', title: 'Later', n: i.pile.total, hint: 'not started', groups: [], pile: pileOf(i, later) },
  ];
}

/** By whose move: the reader's, their agents', someone else's, and nobody's yet. */
function byMove(i: MineInput): MineColumn[] {
  const take = taker();
  const mine = new Set(i.me.map((a) => a.toLowerCase()));
  const held = (r: Row): boolean => r.holders.some((h) => mine.has(h.toLowerCase()));
  const running = new Set(i.running.map((r) => r.key));
  const yours = [...group('Asks you', take(i.asks.map(askOf))), ...group('Freed for you', take(i.freed.map(freedOf))), ...group('You hold', take(i.open.filter((r) => held(r) && !running.has(r.key)).map((r) => rowOf(r, i))))];
  const agents = [...group('Working now', take(i.running.map((r) => rowOf(r, i, 'agent', r.agent ? `${r.agent} working` : 'agent working')))), ...group('Stopped before it finished', take(i.stopped.map((r) => rowOf(r, i, 'stopped'))))];
  // Work in review waits on whoever checks it, so it is someone else's move whether or not anyone holds it yet.
  const cluster = clusterOf(i.open.filter((r) => r.class === 'in-progress' && !held(r) && REVIEW.test(r.state)).map((r) => rowOf(r, i, 'review')), take);
  const others = group('Someone else is on it', take(i.open.filter((r) => (r.holders.length && !held(r)) || (r.class === 'in-progress' && !held(r) && REVIEW.test(r.state))).map((r) => rowOf(r, i, REVIEW.test(r.state) ? 'review' : undefined, r.holders[0] ? `${stateWord(r.state)} · ${r.holders[0]}` : stateWord(r.state)))));
  const nobody = group('Nobody is on it', take(i.open.filter((r) => !r.holders.length).map((r) => rowOf(r, i))));
  return [
    { id: 'yours', title: 'Your move', n: count(yours), hint: 'you act next', groups: yours },
    { id: 'agents', title: 'Your agents', n: count(agents), hint: 'agents act next', groups: agents },
    { id: 'others', title: 'Someone else', n: count(others, cluster), hint: 'waits on them', groups: others, ...(cluster ? { cluster } : {}) },
    { id: 'nobody', title: 'Nobody yet', n: count(nobody), hint: 'nobody is on it', groups: nobody },
  ];
}

/** By program: a column for each program, the busiest first, its work in flight, ready, and not started. */
function byProgram(i: MineInput): MineColumn[] {
  const programs = new Map<string, Row[]>();
  for (const r of i.open) {
    const name = i.programOf(r.workspace);
    programs.set(name, [...(programs.get(name) ?? []), r]);
  }
  return [...programs]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([name, rows]) => {
      const groups = [...group('In flight', rows.filter((r) => r.class === 'in-progress').map((r) => rowOf(r, i))), ...group('Ready', rows.filter((r) => r.class === 'not-started' && ['now', 'next'].includes(horizonOf(r) ?? '')).map((r) => rowOf(r, i))), ...group('Not started', rows.filter((r) => r.class === 'not-started' && !['now', 'next'].includes(horizonOf(r) ?? '')).map((r) => rowOf(r, i)))];
      return { id: `program:${name}`, title: name, n: rows.length, hint: 'open', groups };
    });
}

/** The columns a lens lays out. */
export function layOut(i: MineInput, lens: MineLens): MineColumn[] {
  return lens === 'move' ? byMove(i) : lens === 'program' ? byProgram(i) : byWhen(i);
}
