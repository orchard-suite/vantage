/**
 * Agents (VAN-5017, VAN-5044 point 5, VANW-1357), as the app draws it: one
 * sentence of how many runs work now, how many wait on their person, how
 * many stopped, and how many ran today; then the day itself, every run of
 * today as a lane with its acts on it, as one list or by program. What is
 * not today's (runs that stopped on an earlier day) and the reader's
 * delivered jobs wait in a side panel. Filters read the address: whose
 * agents (the person they act for), which program or space their items are
 * under, and how the lanes group. It replaces the Runs pages, whose
 * addresses lead here.
 */
import { itemHref } from './item-href.ts';
import { NOW } from './orchestrate-page-model.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import type { AgentCard } from '../floor/agents.ts';
import type { NextRead } from '../floor/next.ts';
import type { FloorRun } from '../floor/read.ts';
import type { RunMark, RunSpan } from '../floor/spans.ts';
import { runHref, shortWhen } from '../floor/words.ts';
import type { TodayRun } from './today-model.ts';
import { dayText } from '../day.ts';
import { dayEnd, dayLine, laneState, ranOn, restartOf, type DayLine, type LaneState, type Restart } from './floor-day.ts';

/** A choice the Floor's filters offer: its words and the value it puts in the address. */
export interface FloorChoice {
  readonly label: string;
  readonly value: string;
}

/** One option of a filter: its words, its address, and whether the page is narrowed by it. */
export interface FilterOption {
  readonly label: string;
  readonly href: string;
  readonly pressed: boolean;
}

/** How the day's lanes group: one list, or under each program. */
export type FloorGroup = 'none' | 'program';

/** The Orchestrate page the day of runs sits on: its path, and the address's own words it keeps (its mode). */
export interface FloorAt {
  readonly path: string;
  readonly keep: Readonly<Record<string, string>>;
}

export interface FloorInput {
  readonly at: FloorAt;
  readonly runs: readonly FloorRun[];
  /** When each run held its items. */
  readonly spans: readonly RunSpan[];
  /** Each run's other acts on items that day. */
  readonly marks: readonly RunMark[];
  /** The day's read stopped at its most: the day has more runs than these. */
  readonly cut?: boolean;
  /** The program a space sits under, by the space's slug. */
  readonly programOf: (workspace: string) => string | null;
  /** The reader's job runs, newest first. */
  readonly jobs: readonly TodayRun[];
  readonly reader: string;
  /** The filters as the address names them. */
  readonly owner: string;
  readonly scope: string;
  readonly space: string;
  readonly group: FloorGroup;
  readonly owners: readonly FloorChoice[];
  readonly programs: readonly FloorChoice[];
  /** The space the page is narrowed to, by name. */
  readonly spaceName?: string;
  /** The first instant of the day shown, and that day and today as YYYY-MM-DD. */
  readonly day: Date;
  readonly dayKey: string;
  readonly todayKey: string;
  /** Every day a run the reader may see was at work, oldest first. */
  readonly active: readonly string[];
  readonly now: number;
  /** What comes next after the builders at work; read for today alone. */
  readonly next?: NextRead;
}

/** The day shown and the ways to another: the days before and after it that agents worked, today, and a calendar of every such day. */
export interface DayPager {
  readonly day: string;
  readonly today: string;
  /** The day in words: Today, Yesterday, or Wed, Dec 2. */
  readonly label: string;
  readonly prev?: { readonly href: string; readonly label: string };
  readonly next?: { readonly href: string; readonly label: string };
  /** The page with no day named: today. */
  readonly base: string;
  readonly active: readonly string[];
}

/** A piece of the page's sentence; a count is in its state's color. */
export interface HeadPart {
  readonly text: string;
  readonly href?: string;
  readonly tone?: LaneState | 'next';
}

/** A run that stopped on an earlier day, as the side panel lists it. */
export interface StoppedRow {
  readonly id: string;
  readonly agent: AgentShown;
  readonly key?: string;
  readonly itemHref?: string;
  readonly title: string;
  readonly heard: string;
  /** Its last act, in a few words. */
  readonly last: string | null;
  readonly restart: Restart | null;
  /** Where its notes are read: the run's page. */
  readonly notes: string;
}

/** A delivered job, its repeats folded into one line with how many and since when. */
export interface DeliveredRow extends TodayRun {
  readonly when: string;
  readonly count: number;
  readonly first?: string;
}

export interface FloorView {
  readonly head: readonly HeadPart[];
  readonly reader: string;
  readonly owners: readonly FilterOption[];
  /** Empty when the reader's spaces sit under no program. */
  readonly programs: readonly FilterOption[];
  readonly groups: readonly FilterOption[];
  readonly group: FloorGroup;
  readonly narrowed?: { readonly name: string; readonly every: string };
  readonly day: DayLine;
  readonly pager: DayPager;
  /** Runs that stopped before they finished on an earlier day. */
  readonly earlier: readonly StoppedRow[];
  /** How many such runs the list leaves out. */
  readonly earlierMore: number;
  readonly delivered: readonly DeliveredRow[];
  /** Some filter narrows the page, so an empty one says "here". */
  readonly filtered: boolean;
  /** The day has more runs than its lanes: how many the page draws. */
  readonly cut?: number;
}

/** The most earlier stopped runs and delivered lines the side panel lists. */
export const STOPPED_SHOWN = 8;
export const DELIVERED_SHOWN = 8;

/** Whether the page is a space's Orchestrate, which names its space in its path. */
const spacePage = (at: FloorAt): boolean => at.path.startsWith('/w/');

/** At work now's address on Orchestrate with one filter of the day changed; an empty value drops it. */
export function floorHref(v: Pick<FloorInput, 'owner' | 'scope' | 'space' | 'group' | 'at'> & { readonly dayKey?: string; readonly todayKey?: string }, change: Partial<Record<'owner' | 'scope' | 'space' | 'group' | 'day', string>>): string {
  const next = { ...v.at.keep, tab: 'plans', at: NOW, owner: v.owner, scope: v.scope, space: spacePage(v.at) ? '' : v.space, group: v.group === 'none' ? '' : v.group, day: v.dayKey && v.dayKey !== v.todayKey ? v.dayKey : '', ...change };
  const q = Object.entries(next).filter(([, x]) => x).map(([k, x]) => `${k}=${encodeURIComponent(x)}`).join('&');
  return `${v.at.path}?${q}`;
}

/** A plan opened on the page the day sits on. */
const planHref = (at: FloorAt, key: string): string => `${at.path}?${new URLSearchParams({ ...at.keep, tab: 'plans', at: key })}`;

/** Whom a waiting run waits on: its question's owner, else the person it acts for. */
const waitsOn = (r: FloorRun): string | null => (r.asks ? r.asks.owner : r.person.id);

/**
 * The page's sentence: how many sessions ran today, then how many of them work now, wait on the reader or on someone else, sit open with no item, stopped, and finished, each in its state's color, so the parts add up to the total; then what starts next, and how many jobs ran, counted apart. Each count is the lanes the day draws.
 * A day that is over says how many ran on it and how many of those stopped.
 */
export function floorHead(runs: readonly FloorRun[], day: Date, reader: string, past?: string, next = 0): HeadPart[] {
  const all = runs.filter((r) => ranOn(r, day, dayEnd(day)));
  const on = all.filter((r) => !r.job);
  const jobs = all.length - on.length;
  const apart: HeadPart[] = jobs ? [{ text: ` ${jobs} ${jobs === 1 ? 'job' : 'jobs'} ran.` }] : [];
  const of = (s: LaneState): FloorRun[] => on.filter((r) => laneState(r) === s);
  if (past) {
    const stopped = on.filter((r) => r.stop && Date.parse(r.stop.at) < dayEnd(day).getTime()).length;
    if (!all.length) return [{ text: `No agent ran ${past}.` }];
    if (!on.length) return [{ text: `No session ran ${past}.` }, ...apart];
    return [{ text: `${on.length} ran ${past}` }, ...(stopped ? [{ text: ', ' }, { text: `${stopped} stopped`, tone: 'stopped' as const }] : []), { text: '.' }, ...apart];
  }
  const you = of('waits').filter((r) => waitsOn(r) === reader).length;
  const others = of('waits').length - you;
  const counts: HeadPart[] = [
    ...(of('working').length ? [{ text: `${of('working').length} working`, tone: 'working' as const }] : []),
    ...(you ? [{ text: `${you} ${you === 1 ? 'waits' : 'wait'} on you`, tone: 'waits' as const }] : []),
    ...(others ? [{ text: `${others} ${others === 1 ? 'waits' : 'wait'} on someone else`, tone: 'waits' as const }] : []),
    ...(of('idle').length ? [{ text: `${of('idle').length} idle`, tone: 'idle' as const }] : []),
    ...(of('stopped').length ? [{ text: `${of('stopped').length} stopped`, tone: 'stopped' as const }] : []),
  ];
  const finished = of('finished').length;
  if (counts.length && finished) counts.push({ text: `${finished} finished` });
  if (!counts.length && !next) return [{ text: on.length ? `No agent is at work. ${on.length} ran today.` : all.length ? 'No session ran today.' : 'No agent ran today.' }, ...apart];
  const parts: HeadPart[] = on.length ? [{ text: `${on.length} ${on.length === 1 ? 'run' : 'runs'} today: ` }] : [];
  counts.forEach((c, i) => parts.push(...(i ? [{ text: ', ' }] : []), c));
  // What starts next has not run, so it is said apart from the runs its total counts.
  if (next) parts.push(...(counts.length ? [{ text: '. ' }] : []), { text: `${next} next`, tone: 'next' as const });
  parts.push({ text: '.' }, ...apart);
  return parts;
}

const stoppedRow = (r: FloorRun): StoppedRow => ({
  id: r.id,
  agent: r.agent.shown,
  ...(r.item ? { key: r.item.key, itemHref: itemHref(r.item.workspace, r.item.key) } : {}),
  title: r.item?.title ?? r.name,
  heard: shortWhen(r.heard),
  last: r.last ? r.last.what.slice(0, 200) : null,
  restart: restartOf(r),
  notes: runHref(r.id),
});

/** The reader's jobs, newest first, each run of one job that said the same thing folded into one line. */
export function deliveredRows(jobs: readonly TodayRun[]): DeliveredRow[] {
  const out: DeliveredRow[] = [];
  for (const j of [...jobs].sort((a, b) => b.at.localeCompare(a.at))) {
    const same = out.findIndex((d) => d.who === j.who && d.text === j.text && d.state === j.state);
    if (same >= 0) out[same] = { ...out[same]!, count: out[same]!.count + 1, first: shortWhen(j.at) };
    else if (out.length < DELIVERED_SHOWN) out.push({ ...j, when: shortWhen(j.at), count: 1 });
  }
  return out;
}

/** The people a page of agents offers: anyone, you, then each other person, by name. Data, so the page draws them as a picker. */
export function ownerOptions(owners: readonly FloorChoice[], owner: string, href: (value: string) => string): FilterOption[] {
  return [{ label: 'Anyone', href: href(''), pressed: !owner }, ...owners.map((o) => ({ label: o.label, href: href(o.value), pressed: owner === o.value }))];
}

/** The pager over the days agents worked: the nearest such day on each side, and today after the last. */
export function dayPager(v: Pick<FloorInput, 'owner' | 'scope' | 'space' | 'group' | 'dayKey' | 'todayKey' | 'active' | 'at'>): DayPager {
  const at = (day: string): string => floorHref(v, { day: day === v.todayKey ? '' : day });
  const words = (day: string): string => {
    const t = dayText(day, v.todayKey);
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  const prev = [...v.active].reverse().find((d) => d < v.dayKey);
  const next = v.dayKey < v.todayKey ? (v.active.find((d) => d > v.dayKey && d < v.todayKey) ?? v.todayKey) : undefined;
  return {
    day: v.dayKey,
    today: v.todayKey,
    label: words(v.dayKey),
    ...(prev ? { prev: { href: at(prev), label: words(prev) } } : {}),
    ...(next ? { next: { href: at(next), label: words(next) } } : {}),
    base: floorHref(v, { day: '' }),
    active: v.active,
  };
}

export function floorView(v: FloorInput): FloorView {
  const isToday = v.dayKey === v.todayKey;
  const past = isToday ? undefined : ((t) => (t === 'yesterday' ? t : `on ${t}`))(dayText(v.dayKey, v.todayKey));
  const earlier = isToday ? v.runs.filter((r) => r.state === 'stopped' && !ranOn(r, v.day, dayEnd(v.day))).sort((a, b) => b.heard.localeCompare(a.heard)) : [];
  return {
    head: floorHead(v.runs, v.day, v.reader, past, isToday ? v.next?.items.length : 0),
    reader: v.reader,
    owners: ownerOptions(v.owners, v.owner, (o) => floorHref(v, { owner: o })),
    programs: v.programs.length ? [{ label: 'Every program', href: floorHref(v, { scope: '', space: '' }), pressed: !v.scope && !v.space }, ...v.programs.map((o) => ({ label: o.label, href: floorHref(v, { scope: o.value, space: '' }), pressed: v.scope === o.value }))] : [],
    groups: [
      { label: 'One list', href: floorHref(v, { group: '' }), pressed: v.group === 'none' },
      { label: 'By program', href: floorHref(v, { group: 'program' }), pressed: v.group === 'program' },
    ],
    group: v.group,
    ...(v.space && !spacePage(v.at) ? { narrowed: { name: v.spaceName ?? v.space, every: floorHref(v, { space: '' }) } } : {}),
    day: dayLine(v.runs, v.spans, v.marks, v.programOf, v.reader, v.day, v.now, v.next ? { next: v.next, plan: (key) => planHref(v.at, key) } : undefined),
    pager: dayPager(v),
    earlier: earlier.slice(0, STOPPED_SHOWN).map(stoppedRow),
    earlierMore: Math.max(0, earlier.length - STOPPED_SHOWN),
    delivered: deliveredRows(v.jobs),
    filtered: !!(v.owner || v.scope || v.space),
    ...(v.cut ? { cut: v.runs.filter((r) => ranOn(r, v.day, dayEnd(v.day))).length } : {}),
  };
}

/** The owners the Floor offers: you first, then each person whose agents ran, by name. */
export function ownerChoices(cards: readonly Pick<AgentCard, 'person'>[], runs: readonly FloorRun[], reader: string): FloorChoice[] {
  const seen = new Map<string, string>();
  for (const x of [...cards.map((c) => c.person), ...runs.flatMap((r) => (r.person.id ? [{ id: r.person.id, name: r.person.name }] : []))]) if (!seen.has(x.id)) seen.set(x.id, x.name);
  const out: FloorChoice[] = [{ label: 'You', value: 'me' }];
  for (const [id, name] of [...seen].sort((a, b) => a[1].localeCompare(b[1]))) if (id !== reader) out.push({ label: name.split(/[\s@]/)[0] || name, value: id });
  return out;
}
