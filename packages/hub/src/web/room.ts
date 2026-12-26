/**
 * A space's Overview (VAN-5017, VAN-5044 point 5): its work by class with
 * how much sits in review, what moves by state, what is next in order and
 * whether anything is ordered, the work stuck in review as one cluster,
 * what came in this week and who filed it, what was decided this week and
 * what waits on the reader's ruling, the agents on it since last night,
 * how long work takes from filed to shipped, and what shipped in two
 * weeks for its story. This file reads the model; room-page.ts sends it with the
 * story (overview.ts), and the app draws it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { Registry, Decision } from '../decisions/types.ts';
import type { Row } from '../tracking/read.ts';
import { find, FIND_LIMIT } from '../tracking/read.ts';
import { listDecisions, listDecisionsIn } from '../decisions/read.ts';
import { dayOf, dayStart } from '../day.ts';
import { agentLabel } from '../auth/agents.ts';
import { floorRuns, type FloorRun } from '../floor/read.ts';
import { goalsView, type GoalsView } from '../tracking/goals-view.ts';
import { REVIEW } from './orchestrate-work-model.ts';
import { runQuery } from '../tracking/query-read.ts';
import { ruleableIds } from '../decisions/rule.ts';
import { INCOMING } from './work-saved.ts';

export { CLASSES } from './room-words.ts';
import { DECIDED_DAYS, LANE, LEAD_DAYS, SHIPPED_DAYS, type RoomClass } from './room-words.ts';

/** The most keys the review cluster names. */
const CLUSTER_KEYS = 8;
/** How many of the newest accepted records a space that decided nothing this week shows. */
const LATEST = 3;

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

/** How many in-progress items sit in one state, and whether it is a review. */
export interface RoomState {
  readonly state: string;
  readonly n: number;
  readonly review?: true;
}

/** The middle time from filed to shipped, in days, for work done in the last LEAD_DAYS, and for the LEAD_DAYS before. */
export interface RoomLead {
  readonly days: number;
  readonly before?: number;
}

export interface RoomModel {
  /** Every item of the space's kinds by class, and the total, from the same count the boards make. */
  readonly counts: Readonly<Partial<Record<RoomClass, number>>>;
  readonly total: number;
  /** Items done in the last SHIPPED_DAYS. */
  readonly shipped: number;
  /** In-progress work by its state, the most held first. */
  readonly moving: readonly RoomState[];
  /** In-progress work whose state is a review, as one cluster; absent when none sits there. */
  readonly review?: RoomReview;
  /** Work not started and held by nobody, in the order its kind keeps. */
  readonly next: readonly Row[];
  readonly nextTotal: number;
  /** Any of that work has a place in an order. */
  readonly ordered: boolean;
  /** Work filed this week, newest first, and how many. */
  readonly incoming: readonly Row[];
  readonly incomingTotal: number;
  /** How long its work took from filed to shipped; absent when nothing shipped lately. */
  readonly lead?: RoomLead;
  /** Proposed records that wait on the reader's ruling, newest first, and how many in all. */
  readonly ruling: readonly Decision[];
  readonly rulingTotal: number;
  /** Records accepted this week, newest first, how many, and how many the space keeps accepted. */
  readonly decided: readonly Decision[];
  readonly decidedTotal: number;
  /** The newest accepted records, whenever they were decided, for a space that decided nothing this week. */
  readonly latest: readonly Decision[];
  /** Every record in its registries. */
  readonly records: number;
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

/** In-progress rows counted by state, the most held first. */
export function movingOf(rows: readonly Row[]): RoomState[] {
  const n = new Map<string, number>();
  for (const r of rows) n.set(r.state, (n.get(r.state) ?? 0) + 1);
  return [...n].map(([state, k]) => ({ state, n: k, ...(REVIEW.test(state) ? { review: true as const } : {}) })).sort((a, b) => b.n - a.n || a.state.localeCompare(b.state));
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
  const [counted, flight, next, facts, records, runs, incoming] = await Promise.all([
    has ? find(ctx, p, { kinds: prefixes, countBy: 'class' }) : Promise.resolve({ ...none, counts: {} }),
    has ? find(ctx, p, { kinds: prefixes, class: 'in-progress', limit: FIND_LIMIT }) : Promise.resolve(none),
    has ? find(ctx, p, { kinds: prefixes, class: 'not-started', held: false, limit: LANE, ...order }) : Promise.resolve(none),
    has
      ? ctx.dbRead.query<{ shipped: number; ordered: boolean; lead: number | null; before: number | null }>(
          `select count(*) filter (where i.class = 'done' and i.state_since > now() - make_interval(days => $2))::int as shipped,
                  coalesce(bool_or(i.class = 'not-started' and i.rank is not null), false) as ordered,
                  (percentile_cont(0.5) within group (order by extract(epoch from i.state_since - i.created_at)) filter (where i.class = 'done' and i.state_since > now() - make_interval(days => $3)))::float as lead,
                  (percentile_cont(0.5) within group (order by extract(epoch from i.state_since - i.created_at)) filter (where i.class = 'done' and i.state_since <= now() - make_interval(days => $3) and i.state_since > now() - make_interval(days => $3 * 2)))::float as before
             from items i where i.kind_id = any($1)`,
          [ids, SHIPPED_DAYS, LEAD_DAYS],
        )
      : Promise.resolve([{ shipped: 0, ordered: false, lead: null, before: null }]),
    Promise.all(registries.map((r) => listDecisions(ctx, p, r.prefix))),
    has ? floorRuns(ctx, p, { workspace: ws.id, since: lastNight() }) : Promise.resolve([]),
    has ? runQuery(ctx, p, `${INCOMING} sort: created`, { within: { kinds: prefixes }, limit: LANE }) : Promise.resolve(none),
  ]);
  const since = dayOf(Date.now() - DECIDED_DAYS * 86_400_000);
  const all = records.flat();
  const accepted = all.filter((d) => d.status === 'accepted');
  const newest = [...accepted].sort((a, b) => (b.decidedOn ?? b.updatedOn).localeCompare(a.decidedOn ?? a.updatedOn));
  const recent = newest.filter((d) => (d.decidedOn ?? d.updatedOn) >= since);
  const { review, ruling, rulingTotal, proposed } = await asksOf(ctx, p, all, flight.rows);
  const f = facts[0];
  const days = (s: number | null | undefined): number | undefined => (s == null ? undefined : Math.round((s / 86_400) * 10) / 10);
  const lead = days(f?.lead);
  const before = days(f?.before);
  return {
    counts: counted.counts ?? {},
    total: counted.total,
    shipped: f?.shipped ?? 0,
    moving: movingOf(flight.rows),
    ...(review ? { review } : {}),
    incoming: incoming.rows,
    incomingTotal: incoming.total,
    ...(lead !== undefined ? { lead: { days: lead, ...(before !== undefined ? { before } : {}) } } : {}),
    ruling,
    rulingTotal,
    next: next.rows,
    nextTotal: next.total,
    ordered: f?.ordered ?? false,
    decided: recent.slice(0, LANE),
    decidedTotal: recent.length,
    latest: newest.slice(0, LATEST),
    records: all.length,
    accepted: accepted.length,
    proposed,
    agents: runs.slice(0, LANE).map(roomRun),
  };
}

/** What a space's moves ask of its own records and work: the records that wait on the reader's ruling, newest first; how many are proposed; and its work in review. */
export type RoomAsks = Pick<RoomModel, 'ruling' | 'rulingTotal' | 'proposed' | 'review'>;

async function asksOf(ctx: AppContext, p: Principal, all: readonly Decision[], flight: readonly Row[]): Promise<RoomAsks> {
  const mine = await ruleableIds(ctx.dbRead, p, all.filter((d) => d.status === 'proposed').map((d) => d.id));
  return asksFrom(all, flight, mine);
}

/** A space's asks from its records, its work under way, and the proposals the reader rules. */
function asksFrom(all: readonly Decision[], flight: readonly Row[], mine: ReadonlySet<string>): RoomAsks {
  const review = reviewCluster(flight);
  const proposed = all.filter((d) => d.status === 'proposed');
  const ruling = proposed.filter((d) => mine.has(d.id)).sort((a, b) => b.updatedOn.localeCompare(a.updatedOn));
  return { ruling: ruling.slice(0, LANE), rulingTotal: ruling.length, proposed: proposed.length, ...(review ? { review } : {}) };
}

/**
 * Several spaces' asks at once, each its own: their records read once,
 * their work under way found once while it fits one page, and the
 * proposals the reader rules read once.
 */
export async function roomAsksOf(ctx: AppContext, p: Principal, spaces: readonly { readonly kinds: readonly KindRow[]; readonly registries: readonly Registry[] }[]): Promise<RoomAsks[]> {
  const addresses = (s: (typeof spaces)[number]): string[] => s.kinds.map((k) => k.address);
  const flightOf = async (kinds: readonly string[]): Promise<{ rows: Row[]; total: number }> => (kinds.length ? find(ctx, p, { kinds: [...kinds], class: 'in-progress', limit: FIND_LIMIT }) : { rows: [], total: 0 });
  const [records, all] = await Promise.all([listDecisionsIn(ctx, p, [...new Set(spaces.flatMap((s) => s.registries.map((r) => r.prefix)))]), flightOf([...new Set(spaces.flatMap(addresses))])]);
  const flights =
    all.total <= FIND_LIMIT || spaces.length === 1
      ? spaces.map((s) => {
          const kinds = new Set(addresses(s));
          return all.rows.filter((r) => kinds.has(r.kind));
        })
      : await Promise.all(spaces.map(async (s) => (await flightOf(addresses(s))).rows));
  const mine = await ruleableIds(ctx.dbRead, p, records.filter((d) => d.status === 'proposed').map((d) => d.id));
  return spaces.map((s, i) => {
    const prefixes = new Set(s.registries.map((r) => r.prefix));
    return asksFrom(records.filter((d) => prefixes.has(d.registry)), flights[i]!, mine);
  });
}
