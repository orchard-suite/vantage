/**
 * A space's Overview (VAN-5017, VAN-5044 point 5): its work by class with
 * how much sits in review, what is next in order and whether anything is
 * ordered, the work stuck in review as one cluster, what was decided this
 * week, the agents on it since last night, and what shipped in two weeks
 * for its story. This file reads the model; room-page.ts sends it with the
 * story (overview.ts), and the app draws it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry, Decision } from '../decisions/types.ts';
import type { Row } from '../tracking/read.ts';
import { find, FIND_LIMIT } from '../tracking/read.ts';
import { listDecisions } from '../decisions/read.ts';
import { dayOf, dayStart } from '../day.ts';
import { agentLabel } from '../auth/agents.ts';
import { floorRuns, type FloorRun } from '../floor/read.ts';
import { goalsView, type GoalsView } from '../tracking/goals-view.ts';
import { REVIEW } from './mine-model.ts';

export { CLASSES } from './room-words.ts';
import { DECIDED_DAYS, LANE, SHIPPED_DAYS, type RoomClass } from './room-words.ts';

/** The most keys the review cluster names. */
const CLUSTER_KEYS = 8;

/** Work that sits in review, as one cluster with one act. */
export interface RoomReview {
  readonly n: number;
  readonly keys: readonly string[];
  /** What the act hands Sprout. */
  readonly ask: string;
}

/** One agent run on the space's work since last night. */
export interface RoomRun {
  readonly id: string;
  readonly agent: string;
  readonly for: string;
  readonly state: FloorRun['state'];
  readonly live: boolean;
  readonly item?: { readonly key: string; readonly title: string; readonly workspace: string };
  /** When the hub last heard from it. */
  readonly at: string;
  /** What its finish said, when it finished. */
  readonly summary?: string;
}

export interface RoomModel {
  /** Every item of the space's kinds by class, and the total, from the same count the boards make. */
  readonly counts: Readonly<Partial<Record<RoomClass, number>>>;
  readonly total: number;
  /** Items done in the last SHIPPED_DAYS. */
  readonly shipped: number;
  /** In-progress work whose state is a review, as one cluster; absent when none sits there. */
  readonly review?: RoomReview;
  /** Work not started and held by nobody, in the order its kind keeps. */
  readonly next: readonly Row[];
  readonly nextTotal: number;
  /** Any of that work has a place in an order. */
  readonly ordered: boolean;
  /** Records accepted this week, newest first, how many, and how many the space keeps accepted. */
  readonly decided: readonly Decision[];
  readonly decidedTotal: number;
  readonly accepted: number;
  /** Proposed records in the space's registries. */
  readonly proposed: number;
  /** Agent runs on the space's work since last night, newest heard first. */
  readonly agents: readonly RoomRun[];
}

/** Six in the evening before today, in the hub's zone: "since last night". */
export const lastNight = (now: number = Date.now()): Date => new Date(dayStart(now).getTime() - 6 * 3_600_000);

/** The cluster for the in-progress rows whose state is a review: one act for all of them, or none for fewer than two. */
export function reviewCluster(rows: readonly Row[]): RoomReview | undefined {
  const in_ = rows.filter((r) => REVIEW.test(r.state));
  if (in_.length < 2) return undefined;
  const keys = in_.map((r) => r.key);
  return { n: in_.length, keys: keys.slice(0, CLUSTER_KEYS), ask: `Review these ${in_.length} items with me as a set: ${keys.join(', ')}.` };
}

/** A Floor run as the Overview lists it. */
export function roomRun(r: FloorRun): RoomRun {
  return { id: r.id, agent: agentLabel(r.agent), for: r.person.name, state: r.state, live: r.live, ...(r.item ? { item: { key: r.item.key, title: r.item.title, workspace: r.item.workspace } } : {}), at: r.heard, ...(r.state === 'finished' && r.summary ? { summary: r.summary } : {}) };
}

export async function roomModel(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly slug: string }, kinds: readonly KindRow[], registries: readonly Registry[]): Promise<RoomModel> {
  const prefixes = kinds.map((k) => k.address);
  const ids = kinds.map((k) => k.id);
  const none = { rows: [] as Row[], total: 0 };
  const has = prefixes.length > 0;
  // One kind lists in its own order (horizon, then rank); several read newest first.
  const order = prefixes.length === 1 ? {} : { sort: { by: 'updated' as const, desc: true } };
  const [counted, flight, next, facts, records, runs] = await Promise.all([
    has ? find(ctx, p, { kinds: prefixes, countBy: 'class' }) : Promise.resolve({ ...none, counts: {} }),
    has ? find(ctx, p, { kinds: prefixes, class: 'in-progress', limit: FIND_LIMIT }) : Promise.resolve(none),
    has ? find(ctx, p, { kinds: prefixes, class: 'not-started', held: false, limit: LANE, ...order }) : Promise.resolve(none),
    has
      ? ctx.dbRead.query<{ shipped: number; ordered: boolean }>(
          `select count(*) filter (where i.class = 'done' and i.state_since > now() - make_interval(days => $2))::int as shipped,
                  coalesce(bool_or(i.class = 'not-started' and i.rank is not null), false) as ordered
             from items i where i.kind_id = any($1)`,
          [ids, SHIPPED_DAYS],
        )
      : Promise.resolve([{ shipped: 0, ordered: false }]),
    Promise.all(registries.map((r) => listDecisions(ctx, p, r.prefix))),
    has ? floorRuns(ctx, p, { workspace: ws.id, since: lastNight() }) : Promise.resolve([]),
  ]);
  const since = dayOf(Date.now() - DECIDED_DAYS * 86_400_000);
  const all = records.flat();
  const accepted = all.filter((d) => d.status === 'accepted');
  const recent = accepted.filter((d) => (d.decidedOn ?? d.updatedOn) >= since).sort((a, b) => (b.decidedOn ?? b.updatedOn).localeCompare(a.decidedOn ?? a.updatedOn));
  const review = reviewCluster(flight.rows);
  return {
    counts: counted.counts ?? {},
    total: counted.total,
    shipped: facts[0]?.shipped ?? 0,
    ...(review ? { review } : {}),
    next: next.rows,
    nextTotal: next.total,
    ordered: facts[0]?.ordered ?? false,
    decided: recent.slice(0, LANE),
    decidedTotal: recent.length,
    accepted: accepted.length,
    proposed: all.filter((d) => d.status === 'proposed').length,
    agents: runs.slice(0, LANE).map(roomRun),
  };
}

/**
 * The goals the Overview shows (VAN-3085): this year's, or next year's while
 * this year holds none, so a space that plans ahead shows its plan.
 */
export async function roomGoals(ctx: AppContext, p: Principal, slug: string, year = Number(dayOf().slice(0, 4))): Promise<GoalsView> {
  const held = (v: GoalsView): boolean => (v.person ? v.person.department.length + v.person.personal.length > 0 : v.goals.length > 0);
  const now = await goalsView(ctx, p, slug, year);
  if (held(now)) return now;
  const next = await goalsView(ctx, p, slug, year + 1);
  return held(next) ? next : now;
}
