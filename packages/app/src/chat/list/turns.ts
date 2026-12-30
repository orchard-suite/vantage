/**
 * The order of a person's conversation list: by space, and in each space by
 * whose move it is. What needs the person comes first, the one that waited
 * longest on top, then what is paused, what is done and ready to settle, and
 * the quiet, newest first. What works by itself or waits on someone else
 * goes last, dimmed, and two or more of those fold into one line. A space
 * shows six rows, then the rest under one press. Spaces stand where the
 * person dragged them, the others by name after those, and the chats of no
 * space last, so a space never jumps when something in it needs the person.
 * While the pointer is on the list each row holds its place.
 */
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { isWokeUnseen, wokeAt } from './snooze.ts';
import { resolveActivityTimestamp } from './sort.ts';
import { resolveStatusPill, workSaid } from './status.ts';

/** How a conversation stands, when that is anything but quiet. */
export type Turn = 'answer' | 'approve' | 'failed' | 'woke' | 'paused' | 'done' | 'waiting' | 'working';

const TIER: Record<Turn, number> = { answer: 0, approve: 0, failed: 0, woke: 0, paused: 1, done: 2, waiting: 4, working: 5 };
const QUIET_TIER = 3;

/** Whose move it is; none for a conversation the person has seen as it stands. */
export function chatTurn(c: ConversationSummary, now: string): Turn | null {
  const pill = resolveStatusPill(c)?.kind;
  if (pill === 'waiting') return 'answer';
  if (pill === 'working') return 'working';
  if (pill === 'approval') return 'approve';
  if (pill === 'failed') return 'failed';
  if (isWokeUnseen({ wokeAt: wokeAt(c, { now }), settled: c.settledAt !== undefined, visitedAt: c.visitedAt, endedAt: c.endedAt })) return 'woke';
  if (c.mark?.stand?.kind === 'paused') return c.mark.stand.theirs ? 'waiting' : 'paused';
  if (pill === 'completed') return 'done';
  return workSaid(c)?.stand === 'waiting' ? 'waiting' : null;
}

export const needsYou = (turn: Turn | null): boolean => turn !== null && TIER[turn] === 0;
/** It works by itself or waits on someone else: nothing for the person to do. */
export const isAway = (turn: Turn | null): boolean => turn === 'working' || turn === 'waiting';

/** Where a row stands in its space: its rung, and the time it is ordered by there. */
export interface Place {
  readonly tier: number;
  readonly at: number;
}

export function placeOf(c: ConversationSummary, now: string): Place {
  const turn = chatTurn(c, now);
  const at = Date.parse((turn === 'woke' ? wokeAt(c, { now }) : resolveActivityTimestamp(c)) ?? c.updatedAt);
  return { tier: turn === null ? QUIET_TIER : TIER[turn], at: Number.isNaN(at) ? 0 : at };
}

/** The key of the group that holds the chats of no space. */
export const NO_SPACE = '';

export interface SpaceGroup {
  /** The space's slug, or none for the chats of no space. */
  readonly key: string;
  readonly name: string;
  /** Every conversation of the space, in order. */
  readonly all: readonly ConversationSummary[];
  /** What is the person's to look at, then what goes on without them. */
  readonly rows: readonly ConversationSummary[];
  readonly away: readonly ConversationSummary[];
}

/** The active conversations as the list shows them, by space. `held` keeps the places rows had when the pointer came onto the list. */
export function groupBySpace(active: readonly ConversationSummary[], now: string, order: readonly string[], held?: ReadonlyMap<string, Place>): readonly SpaceGroup[] {
  const bySpace = new Map<string, { readonly name: string; readonly list: { readonly c: ConversationSummary; readonly place: Place }[] }>();
  for (const c of active) {
    const key = c.space?.slug ?? NO_SPACE;
    const group = bySpace.get(key) ?? { name: c.space?.name ?? 'No space', list: [] };
    group.list.push({ c, place: held?.get(c.id) ?? placeOf(c, now) });
    bySpace.set(key, group);
  }
  const seat = (key: string): number => (key === NO_SPACE ? Number.POSITIVE_INFINITY : order.includes(key) ? order.indexOf(key) : order.length);
  return [...bySpace]
    .sort(([a, x], [b, y]) => (seat(a) === seat(b) ? x.name.localeCompare(y.name) || a.localeCompare(b) : seat(a) - seat(b)))
    .map(([key, { name, list }]) => {
      list.sort((a, b) => a.place.tier - b.place.tier || (a.place.tier === 0 ? a.place.at - b.place.at : b.place.at - a.place.at) || a.c.id.localeCompare(b.c.id));
      const pick = (away: boolean) => list.filter((r) => r.place.tier > QUIET_TIER === away).map((r) => r.c);
      const [rows, away] = [pick(false), pick(true)];
      return { key, name, all: [...rows, ...away], rows, away };
    });
}

/** How many rows a space shows before the rest go under one press. */
export const FOLD_AT = 6;

/** The rows a fold shows and those it holds back. The conversation on screen is never held back. */
export function foldRows(rows: readonly ConversationSummary[], open: boolean, shown: string | null, at = FOLD_AT): { readonly seen: readonly ConversationSummary[]; readonly hidden: readonly ConversationSummary[] } {
  if (open || rows.length <= at) return { seen: rows, hidden: [] };
  const rest = rows.slice(at);
  return { seen: [...rows.slice(0, at), ...rest.filter((c) => c.id === shown)], hidden: rest.filter((c) => c.id !== shown) };
}

/** The one line two or more chats that go on by themselves fold into: "2 working, 1 waiting". */
export function awayWords(away: readonly ConversationSummary[], now: string): string {
  const working = away.filter((c) => chatTurn(c, now) !== 'waiting').length;
  const waiting = away.length - working;
  return [working ? `${working} working` : '', waiting ? `${waiting} waiting` : ''].filter(Boolean).join(', ');
}

/** The one thing worth a dot among rows out of sight, the most pressing first. */
export type DotKind = 'need' | 'failed' | 'done' | 'work';
export function dotOf(rows: readonly ConversationSummary[], now: string): DotKind | null {
  const turns = new Set(rows.map((c) => chatTurn(c, now)));
  if (turns.has('answer') || turns.has('approve') || turns.has('woke')) return 'need';
  if (turns.has('failed')) return 'failed';
  if (turns.has('done')) return 'done';
  return turns.has('working') ? 'work' : null;
}

/** The person's order of spaces after a drag puts `moved` before `before`, or last. Spaces out of sight now keep their place. */
export function placeSpace(order: readonly string[], shown: readonly string[], moved: string, before: string | null): readonly string[] {
  const all = [...order, ...shown.filter((key) => key !== NO_SPACE && !order.includes(key))].filter((key) => key !== moved);
  const at = before === null || before === NO_SPACE ? -1 : all.indexOf(before);
  return at === -1 ? [...all, moved] : [...all.slice(0, at), moved, ...all.slice(at)];
}

const MINUTE = 60_000;

/** How long ago, in the fewest letters: now, 5m, 3h, 12d. */
export function ageText(at: string | null, now: string): string {
  const minutes = at === null ? 0 : Math.floor((Date.parse(now) - Date.parse(at)) / MINUTE);
  if (!(minutes >= 1)) return 'now';
  return minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
}
