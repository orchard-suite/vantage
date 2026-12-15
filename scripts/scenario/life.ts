/**
 * One made-up item's life, as the events its people and the hub would
 * have written (DEV-3004): it is filed, moved along its lifecycle to a
 * state picked for it, held while a holder's move needs it, linked under
 * a roadmap item, noted, and watched, at times spread over the past year.
 * Pure: the same inputs give the same events, so two fills of one shape
 * hold the same history.
 */
import type { KindDef } from '../../packages/hub/src/tracking/kinds.ts';
import { checkMoveFrom } from '../../packages/hub/src/tracking/proof-check.ts';
import type { EventData, LabelValue } from '../../packages/hub/src/tracking/state.ts';
import type { ActorKind } from '../../packages/hub/src/tracking/store.ts';
import { stopsIn } from '../../packages/hub/src/tracking/worked.ts';
import { prose } from './text.ts';

type Move = KindDef['moves'][number];
type Class = KindDef['states'][number]['class'];

/** How far back the made-up history reaches. */
export const SPAN_DAYS = 365;
const DAY = 86_400_000;
/** The longest gap between two events of one item, in minutes. */
const GAP_MAX_MINUTES = 4 * 24 * 60;

/** The share of a hub's items that stands in each class: most work is done, a part is under way, a part waits, a few were set aside. */
const CLASS_SHARE: readonly (readonly [Class, number])[] = [
  ['done', 0.45],
  ['in-progress', 0.15],
  ['not-started', 0.3],
  ['parked', 0.1],
];

/** Who makes an event: a person, or the hub when a move is its proof's. */
export interface Act {
  readonly userId: string | null;
  readonly kind: ActorKind;
  readonly surface: string;
}

export interface Planned {
  readonly data: EventData;
  readonly by: Act;
  /** Milliseconds since the epoch. */
  readonly at: number;
  readonly answer: string;
}

export interface ItemPlan {
  readonly i: number;
  readonly key: string;
  readonly number: number;
  readonly title: string;
  readonly kindId: string;
  readonly workspaceId: string;
  readonly series: string;
  readonly scope: string | null;
  readonly bodyId: string;
  readonly body: string;
  readonly labels: Readonly<Record<string, LabelValue>>;
  readonly askerId: string;
  readonly ownerId: string;
  /** The people of the space, who note and watch it in turn. */
  readonly members: readonly string[];
  /** Events in all, the created event with them. */
  readonly want: number;
  /** The roadmap item it is part of, by id. */
  readonly parent?: string;
  /** When it is filed, in milliseconds. */
  readonly filed: number;
  readonly now: number;
  readonly noteShare: number;
  readonly textBytes: number;
}

const HUB_ACT: Act = { userId: null, kind: 'system', surface: 'system' };
const person = (userId: string): Act => ({ userId, kind: 'person', surface: 'browser' });

/** A spread number in [0, 1) for `i`, the same every time. */
export const spread = (i: number, salt = 0): number => {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4_294_967_296;
};

/** The shortest run of moves from the kind's first state to each state it reaches, proof moves and all. */
export function paths(def: KindDef): Map<string, Move[]> {
  const start = def.states[0]!.id;
  const by = new Map<string, Move[]>([[start, []]]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    for (const m of def.moves) {
      if (m.from !== at || by.has(m.to) || m.needs?.some((n) => n.startsWith('link'))) continue;
      by.set(m.to, [...by.get(at)!, m]);
      queue.push(m.to);
    }
  }
  return by;
}

/**
 * The state item `i` ends in: a class by its share, then a state of that
 * class the kind reaches. Never a check: an item waiting there with no
 * evidence is sent back by the hub as soon as it looks.
 */
export function target(def: KindDef, reach: ReadonlyMap<string, Move[]>, i: number): string {
  const u = spread(i, 7);
  let sum = 0;
  const wanted = CLASS_SHARE.find(([, share]) => (sum += share) > u)?.[0] ?? 'not-started';
  const can = def.states.filter((s) => reach.has(s.id) && !checkMoveFrom(def, s.id));
  const of = can.filter((s) => s.class === wanted);
  const pool = of.length ? of : can;
  return pool[Math.floor(spread(i, 11) * pool.length)]!.id;
}

/** The events of one item, in order, each later than the one before and none after `now`. */
export function lifeOf(p: ItemPlan, def: KindDef, reach: ReadonlyMap<string, Move[]>): Planned[] {
  const start = def.states[0]!;
  const out: Planned[] = [];
  let at = p.filed;
  let step = 0;
  const add = (data: EventData, by: Act, answer: string): void => {
    out.push({ data, by, at, answer });
    // The next event comes minutes to days later, and never after now.
    at = Math.min(p.now - 1, at + 1 + Math.floor(spread(p.i, 100 + ++step) ** 3 * GAP_MAX_MINUTES * 60_000));
  };
  add({ type: 'created', key: p.key, number: p.number, series: p.series, kindId: p.kindId, workspaceId: p.workspaceId, ref: null, title: p.title, state: start.id, class: start.class, askerId: p.askerId, labels: p.labels, revision: null, bodyId: p.bodyId, owner: { kind: 'user', id: p.ownerId }, scope: p.scope }, person(p.askerId), `created ${p.key}: ${p.title}`);
  let holding = false;
  for (const m of reach.get(target(def, reach, p.i)) ?? []) {
    const proof = (m.who ?? []).every((w) => w === 'proof');
    if (!proof && m.who?.includes('holder') && !m.who.includes('author') && !holding) {
      add({ type: 'held', userId: p.ownerId }, person(p.ownerId), `you hold ${p.key}`);
      holding = true;
    }
    const to = def.states.find((s) => s.id === m.to)!;
    const from = def.states.find((s) => s.id === m.from)!;
    const note = m.needs?.includes('note') ? { note: `Moved to ${m.to}.` } : {};
    add({ type: 'moved', from: m.from, to: m.to, class: to.class, ...note }, proof ? HUB_ACT : person(p.ownerId), `moved ${p.key} to ${m.to}`);
    // A person who starts the work holds it while they work it, as the hub's move does.
    if (!proof && !holding && (from.class === 'not-started' || from.class === 'done') && stopsIn(def, m.to)) {
      add({ type: 'held', userId: p.ownerId }, person(p.ownerId), `you hold ${p.key} while you work it`);
      holding = true;
    }
    if (holding && (to.class === 'done' || to.class === 'parked')) {
      add({ type: 'released', userId: p.ownerId }, person(p.ownerId), `you let ${p.key} go`);
      holding = false;
    }
  }
  if (p.parent) add({ type: 'linked', rel: 'part-of', target: p.parent }, person(p.ownerId), `${p.key} is part of its roadmap item`);
  const rest = Math.max(0, p.want - out.length);
  const notes = Math.min(rest, Math.round(p.want * p.noteShare));
  const who = (n: number): string => p.members[(p.i + n) % p.members.length]!;
  // Notes and watches take turns, so an item's talk runs through its whole life.
  for (let n = 0, w = 0; n < notes || w < Math.floor((rest - notes) / 2); ) {
    if (n < notes && (n <= w || w >= Math.floor((rest - notes) / 2))) {
      add({ type: 'noted', text: prose(p.i * 17 + n, p.textBytes) }, person(who(n)), `noted on ${p.key}`);
      n++;
    } else {
      const u = who(w + 3);
      add({ type: 'watched', userId: u }, person(u), `you watch ${p.key}`);
      add({ type: 'unwatched', userId: u }, person(u), `you no longer watch ${p.key}`);
      w++;
    }
  }
  return out;
}

/** When item `i` of `n` in a space is filed: roadmap items first, then the work under them, spread over the span. */
export function filedAt(i: number, n: number, now: number): number {
  const from = now - SPAN_DAYS * DAY;
  return Math.floor(from + ((i + spread(i, 3)) / Math.max(1, n)) * SPAN_DAYS * DAY * 0.9);
}
