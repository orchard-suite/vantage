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
import { normalAddress } from '../auth/address.ts';
import { agentLabel } from '../auth/agents.ts';
import { floorRuns, type FloorRun } from '../floor/read.ts';
import { goalsView, type GoalsView } from '../tracking/goals-view.ts';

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
  /** Agents that worked here lately and hold nothing here now, each with the run it works elsewhere. */
  readonly away: readonly RoomAway[];
}

/** An agent that worked in the space lately, holds nothing in it now, and works elsewhere: its run there, from the Floor (VAN-5017). */
export interface RoomAway {
  /** The agent's label, as items name it. */
  readonly agent: string;
  readonly for: string;
  readonly run: FloorRun;
}

/**
 * The agents that acted in the space within the Floor's window, hold
 * nothing in it now, and claim an item in another space: each with that
 * run, newest heard first. An agent idle everywhere is left out; it is on
 * the Floor.
 */
export function awayAgents(here: readonly FloorRun[], everywhere: readonly FloorRun[], members: readonly RoomMember[], slug: string): RoomAway[] {
  const holding = new Set(members.filter((m) => m.kind === 'agent').map((m) => m.who));
  const seen = new Map<string, FloorRun>();
  for (const r of here) if (!holding.has(agentLabel(r.agent)) && !seen.has(r.agent.id)) seen.set(r.agent.id, r);
  const out: RoomAway[] = [];
  for (const [id, r] of seen) {
    const run = everywhere.filter((x) => x.agent.id === id && x.state === 'working' && x.claimed && x.item && x.item.workspace !== slug).sort((a, b) => b.heard.localeCompare(a.heard))[0];
    if (run) out.push({ agent: agentLabel(r.agent), for: run.person.name, run });
  }
  return out.sort((a, b) => b.run.heard.localeCompare(a.run.heard));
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

export async function roomModel(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly slug: string }, kinds: readonly KindRow[], registries: readonly Registry[], me: readonly string[]): Promise<RoomModel> {
  const prefixes = kinds.map((k) => k.prefix);
  const none = { rows: [] as Row[], total: 0 };
  const [counted, held, nextUp, unheld, records] = await Promise.all([
    prefixes.length ? find(ctx, p, { kinds: prefixes, countBy: 'class' }) : Promise.resolve({ ...none, counts: {} }),
    prefixes.length ? find(ctx, p, { kinds: prefixes, open: true, held: true, sort: { by: 'updated', desc: true }, limit: FIND_LIMIT }) : Promise.resolve(none),
    prefixes.length ? find(ctx, p, { kinds: prefixes, open: true, held: false, labels: { horizon: 'next' }, limit: LANE }) : Promise.resolve(none),
    prefixes.length ? find(ctx, p, { kinds: prefixes, open: true, held: false, limit: LANE }) : Promise.resolve(none),
    Promise.all(registries.map((r) => listDecisions(ctx, p, r.prefix))),
  ]);
  const members = groupRoom(held.rows, me);
  // Only an agent that worked here and holds nothing here now asks where else it works.
  const here = prefixes.length ? await floorRuns(ctx, p, { workspace: ws.id }) : [];
  const holding = new Set(members.filter((m) => m.kind === 'agent').map((m) => m.who));
  const away = here.some((r) => !holding.has(agentLabel(r.agent))) ? awayAgents(here, await floorRuns(ctx, p), members, ws.slug) : [];
  // Next is the next horizon where the kinds keep one, else the open work nobody holds.
  const next = nextUp.rows.length ? nextUp : unheld;
  const since = dayOf(Date.now() - DECIDED_DAYS * 86_400_000);
  const all = records.flat();
  const recent = all.filter((d) => d.status === 'accepted' && (d.decidedOn ?? d.updatedOn) >= since).sort((a, b) => (b.decidedOn ?? b.updatedOn).localeCompare(a.decidedOn ?? a.updatedOn));
  return {
    counts: counted.counts ?? {},
    total: counted.total,
    members,
    heldTotal: held.total,
    next: next.rows,
    nextTotal: next.total,
    decided: recent.slice(0, LANE),
    decidedTotal: recent.length,
    proposed: all.filter((d) => d.status === 'proposed').length,
    away,
  };
}

/**
 * The goals the Room shows (VAN-3085): this year's, or next year's while
 * this year holds none, so a space that plans ahead shows its plan.
 */
export async function roomGoals(ctx: AppContext, p: Principal, slug: string, year = Number(dayOf().slice(0, 4))): Promise<GoalsView> {
  const held = (v: GoalsView): boolean => (v.person ? v.person.department.length + v.person.personal.length > 0 : v.goals.length > 0);
  const now = await goalsView(ctx, p, slug, year);
  if (held(now)) return now;
  const next = await goalsView(ctx, p, slug, year + 1);
  return held(next) ? next : now;
}
