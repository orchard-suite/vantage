/**
 * A space's Room (VAN-5017): the space grouped by who holds what. One row
 * per person and per agent with the open items each holds now, then what
 * is next and nobody holds, what was decided lately, and the space's
 * newest documents. The boards by state stay one switch away (VAN-3060).
 * This file reads the model; room-view.ts draws it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry, Decision } from '../decisions/types.ts';
import type { Row } from '../tracking/read.ts';
import { find, FIND_LIMIT } from '../tracking/read.ts';
import { listDecisions } from '../decisions/read.ts';
import { dayOf } from '../day.ts';
import { normalAddress } from '../auth/people.ts';

export const CLASSES = ['not-started', 'in-progress', 'done', 'parked'] as const;

/** One person or agent in the Room, with what they hold here now. */
export interface RoomMember {
  readonly kind: 'person' | 'agent';
  /** A person's address, or an agent's label. */
  readonly who: string;
  /** For an agent: the person it works for. */
  readonly for?: string;
  /** For an agent: its run beats now. */
  readonly live?: boolean;
  readonly held: readonly Row[];
}

export interface RoomModel {
  /** Every item of the space's kinds by class, and the total, from the same count the boards make. */
  readonly counts: Readonly<Partial<Record<(typeof CLASSES)[number], number>>>;
  readonly total: number;
  readonly members: readonly RoomMember[];
  /** Open items held by someone that the Room read; past FIND_LIMIT the rest are on the boards. */
  readonly heldTotal: number;
  /** Open work nobody holds, the next horizon first. */
  readonly next: readonly Row[];
  readonly nextTotal: number;
  /** Records accepted in the last two weeks, newest first, and how many there are. */
  readonly decided: readonly Decision[];
  readonly decidedTotal: number;
  /** Proposed records in the space's registries. */
  readonly proposed: number;
}

/** How far back Decided lately looks. */
export const DECIDED_DAYS = 14;
/** How many rows Next and Decided lately show. */
const LANE = 6;

/**
 * Groups held items by who holds them: an item an agent's live run works
 * belongs to that agent; any other to each person who holds it. The reader
 * comes first, then people and agents by how much they hold, then by name.
 */
export function groupRoom(rows: readonly Row[], me: readonly string[] = []): RoomMember[] {
  const by = new Map<string, { kind: 'person' | 'agent'; who: string; for?: string; live: boolean; held: Row[] }>();
  const add = (id: string, m: { kind: 'person' | 'agent'; who: string; for?: string; live: boolean }, r: Row): void => {
    const at = by.get(id) ?? { ...m, held: [] };
    if (m.live) at.live = true;
    at.held.push(r);
    by.set(id, at);
  };
  for (const r of rows) {
    if (r.agent && r.run) add(`agent:${r.agent}`, { kind: 'agent', who: r.agent, ...(r.agentFor ? { for: r.agentFor } : {}), live: !!r.beats }, r);
    else for (const h of r.holders) add(`person:${normalAddress(h) ?? h}`, { kind: 'person', who: h, live: false }, r);
  }
  const mine = new Set(me.map((x) => normalAddress(x) ?? x));
  const isMe = (m: { kind: string; who: string }): boolean => m.kind === 'person' && mine.has(normalAddress(m.who) ?? m.who);
  return [...by.values()]
    .sort((a, b) => Number(isMe(b)) - Number(isMe(a)) || b.held.length - a.held.length || Number(a.kind === 'agent') - Number(b.kind === 'agent') || a.who.localeCompare(b.who))
    .map((m) => ({ kind: m.kind, who: m.who, ...(m.for ? { for: m.for } : {}), ...(m.kind === 'agent' ? { live: m.live } : {}), held: m.held }));
}

export async function roomModel(ctx: AppContext, p: Principal, kinds: readonly KindRow[], registries: readonly Registry[], me: readonly string[]): Promise<RoomModel> {
  const prefixes = kinds.map((k) => k.prefix);
  const none = { rows: [] as Row[], total: 0 };
  const [counted, held, nextUp, unheld, records] = await Promise.all([
    prefixes.length ? find(ctx, p, { kinds: prefixes, countBy: 'class' }) : Promise.resolve({ ...none, counts: {} }),
    prefixes.length ? find(ctx, p, { kinds: prefixes, open: true, held: true, sort: { by: 'updated', desc: true }, limit: FIND_LIMIT }) : Promise.resolve(none),
    prefixes.length ? find(ctx, p, { kinds: prefixes, open: true, held: false, labels: { horizon: 'next' }, limit: LANE }) : Promise.resolve(none),
    prefixes.length ? find(ctx, p, { kinds: prefixes, open: true, held: false, limit: LANE }) : Promise.resolve(none),
    Promise.all(registries.map((r) => listDecisions(ctx, p, r.prefix))),
  ]);
  // Next is the next horizon where the kinds keep one, else the open work nobody holds.
  const next = nextUp.rows.length ? nextUp : unheld;
  const since = dayOf(Date.now() - DECIDED_DAYS * 86_400_000);
  const all = records.flat();
  const recent = all.filter((d) => d.status === 'accepted' && (d.decidedOn ?? d.updatedOn) >= since).sort((a, b) => (b.decidedOn ?? b.updatedOn).localeCompare(a.decidedOn ?? a.updatedOn));
  return {
    counts: counted.counts ?? {},
    total: counted.total,
    members: groupRoom(held.rows, me),
    heldTotal: held.total,
    next: next.rows,
    nextTotal: next.total,
    decided: recent.slice(0, LANE),
    decidedTotal: recent.length,
    proposed: all.filter((d) => d.status === 'proposed').length,
  };
}
