/**
 * The five groups (VAN-0032): where each open part of a schedule stands for
 * its reader, and where an epic, a sprint, or a program stands from its
 * parts. Needs you is the reader's own move: an answer, a review, an
 * approval, a ruling, an apply. Building is a builder at it or on its way,
 * or a person holding it. Waiting is other open work, or another person's
 * answer, in its way, or a start that waits for a yes, for a builder, for
 * spend, or for its machine. Ready is the rest, paused work and a start that failed
 * included. Shipped is what the hub
 * counts as finished; a schedule holds only open work, so it is never
 * counted here.
 */
import { runOf, standingOf, workLeft, type Standing } from './initiatives.ts';
import { minutesText } from './run-lane.ts';
import { startingWords, type ScheduleCard, type ScheduleData, type ScheduleProgram, type ScheduleStream, type Starting } from './schedule.ts';

export { manned, minutesText, startingWords } from './schedule.ts';
export { waitsOutside, waitedBy, type Crossing } from './initiatives.ts';

export const GROUPS = ['you', 'building', 'ready', 'waiting', 'shipped'] as const;
export type Group = (typeof GROUPS)[number];
/** A group an open part can be in. */
export type OpenGroup = Exclude<Group, 'shipped'>;

export const GROUP_WORD: Readonly<Record<Group, string>> = { you: 'Needs you', building: 'Building', ready: 'Ready', waiting: 'Waiting', shipped: 'Shipped' };

/** How many things stand in each group. Shipped is absent where nobody counted it. */
export type Counts = { readonly [G in OpenGroup]: number } & { readonly shipped?: number };

export const NO_COUNTS: Counts = { you: 0, building: 0, ready: 0, waiting: 0 };

/** The keys that ask the reader for something, as their Inbox counts them. A builder that looks stuck is theirs to look at, and work that waits only for a start is ready: neither is an ask. */
export const yourKeys = (d: ScheduleData): ReadonlySet<string> => new Set(d.moves.filter((m) => m.act !== 'nudge' && m.act !== 'start').map((m) => m.key));

/** A start with no builder at it yet, as a row of any list says it: its group, its line, and the one act on it. */
export function startRow(s: Starting, waits: boolean): { readonly group: 'building' | 'waiting' | 'ready'; readonly note: string; readonly act: 'stop' | 'start' } {
  const failed = s.step === 'failed';
  return { group: s.step === 'opening' ? 'building' : !failed || waits ? 'waiting' : 'ready', note: startingWords(s), act: failed ? 'start' : 'stop' };
}

/** Where one open part stands for its reader. */
export function cardGroup(c: Pick<ScheduleCard, 'key' | 'starting' | 'waitsOn' | 'live' | 'held' | 'says'>, yours: ReadonlySet<string>): OpenGroup {
  // A start already pressed is no longer the reader's to press, whatever the item waited on before it.
  // One that waits for a yes is theirs when it asks them.
  if (c.starting?.step === 'asked' && yours.has(c.key)) return 'you';
  if (c.starting) return startRow(c.starting, c.waitsOn.length > 0).group;
  if (yours.has(c.key)) return 'you';
  if (c.live || c.held) return 'building';
  if (c.waitsOn.length || c.says?.includes('asks a question')) return 'waiting';
  return 'ready';
}

/** The counts of some open parts, with shipped when it was counted. */
export function countOf(groups: readonly OpenGroup[], shipped?: number): Counts {
  const n = { you: 0, building: 0, ready: 0, waiting: 0 };
  for (const g of groups) n[g]++;
  return shipped === undefined ? n : { ...n, shipped };
}

/** Adds counts together; shipped stays absent unless every one counted it. */
export function sumOf(all: readonly Counts[]): Counts {
  const n = { you: 0, building: 0, ready: 0, waiting: 0 };
  let shipped: number | undefined = 0;
  for (const c of all) {
    for (const g of ['you', 'building', 'ready', 'waiting'] as const) n[g] += c[g];
    shipped = shipped === undefined || c.shipped === undefined ? undefined : shipped + c.shipped;
  }
  return shipped === undefined ? n : { ...n, shipped };
}

/** One epic as every zoom reads it. */
export interface EpicStand {
  readonly stream: ScheduleStream;
  readonly program: ScheduleProgram;
  /** Its open parts in the order they run. */
  readonly run: readonly ScheduleCard[];
  /** Where the epic stands as one thing. */
  readonly group: Group;
  /** Moving, paused, blocked, or not started. */
  readonly standing: Standing;
  /** Its parts by group: the open ones it holds, and the ones it shipped. */
  readonly counts: Counts;
  /** Open parts past the ones the schedule drew, so not counted in a group. */
  readonly unread: number;
  /** Agent minutes it likely still takes, one part after another. */
  readonly likely: number;
}

/** Where an epic stands: the reader's move if any part needs them, building if any part builds, waiting when every open part waits, else ready. */
export function epicStand(d: ScheduleData, p: ScheduleProgram, s: ScheduleStream, yours = yourKeys(d)): EpicStand {
  const run = runOf(p, s.key);
  const counts = countOf(run.map((c) => cardGroup(c, yours)), s.shipped);
  const group: Group = !run.length && !s.open ? 'shipped' : counts.you ? 'you' : counts.building || s.held ? 'building' : run.length && !counts.ready ? 'waiting' : 'ready';
  return { stream: s, program: p, run, group, standing: standingOf(run, s), counts, unread: Math.max(0, s.open - run.length), likely: workLeft(run).likely };
}

/** Every epic of a schedule, program by program. */
export const epicsOf = (d: ScheduleData): EpicStand[] => {
  const yours = yourKeys(d);
  return d.programs.flatMap((p) => p.streams.map((s) => epicStand(d, p, s, yours)));
};

/** Open parts in no epic, here or in another program. */
export function looseOf(p: ScheduleProgram): number {
  const line = p.tray.find((l) => !l.key);
  return line ? line.open - (line.across ?? 0) : Object.values(p.cards).filter((c) => !c.stream && !c.under).length;
}

/** The open parts planned in a sprint, by group. */
export function sprintCounts(d: ScheduleData, plan: string, shipped?: number): Counts {
  const yours = yourKeys(d);
  return countOf(
    d.programs.flatMap((p) => Object.values(p.cards).filter((c) => c.plan === plan)).map((c) => cardGroup(c, yours)),
    shipped,
  );
}
