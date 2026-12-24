/**
 * Items and their whole history, written in bulk (DEV-3004). Each item's
 * events come from its made-up life (life.ts); every event of the fill
 * takes its feed position in the order of its time, so the feed reads as
 * a year of work would. An item's row is the hub's own fold of its events,
 * written with its body, its links, and who it names, as a restore leaves
 * them; nothing is sent to the outbox or the routines, since history
 * arriving is no change. A shape with spreads makes the hub as uneven as
 * the one it was counted from (spread.ts): how long each item's history
 * runs, who holds it, which parent it is part of, how deep it sits, and
 * how long its body and notes are, each around the shape's own totals.
 */
import type { Db } from '../../packages/hub/src/db/db.ts';
import { randomId } from '../../packages/hub/src/crypto.ts';
import { ulid } from '../../packages/hub/src/decisions/ulid.ts';
import { namedBy, type Members } from '../../packages/hub/src/tracking/gate.ts';
import type { KindDef } from '../../packages/hub/src/tracking/kinds.ts';
import { checkLabels } from '../../packages/hub/src/tracking/labels.ts';
import { landsIn } from '../../packages/hub/src/tracking/now-gate.ts';
import { fold, type ItemState, type LabelValue } from '../../packages/hub/src/tracking/state.ts';
import { openIn } from '../../packages/hub/src/tracking/open-lines.ts';
import { ITEM_COLUMNS, makeMonths, rowOf, searchSql } from '../../packages/hub/src/tracking/store.ts';
import type { Space } from './fill-spaces.ts';
import { filedAt, lifeOf, paths, type ItemPlan, type Planned } from './life.ts';
import { chunks, inTurn, insert, type Row } from './rows.ts';
import type { Shape, SpaceShape, Spreads } from './shape.ts';
import { meanOf, pick, shareOf, valueAt, weightsOf } from './spread.ts';
import { body, title } from './text.ts';

/** How many items one transaction writes, with all their events. */
const ITEMS_AT_ONCE = 1_000;
/** How many transactions write at once. */
const WRITERS = 8;
/** Positions drawn from the feed's sequence in one statement. */
const DRAW = 500_000;
/** The most events whose times are held at once: a larger fill takes its spaces in runs, each in time order within. */
const GROUP_EVENTS = 20_000_000;
/** Nobody is named by a role: the made-up kinds have no roster. */
const NO_MEMBERS: Members = new Map();

/** Salts that keep each measure's draw for one item apart from the others'. */
const SALT = { events: 1, owner: 2, parent: 3, depth: 4, text: 5 } as const;

/** How many events item `i` of a space is given: the space's mean, as uneven as the spread, or from half to one and a half times it with none. */
export function eventsFor(space: SpaceShape, i: number, spreads?: Spreads): number {
  if (!space.items) return 0;
  const mean = space.events / space.items;
  const s = spreads?.eventsPerItem;
  if (!s || meanOf(s) <= 0) return Math.round(mean * (0.5 + ((i * 37) % 101) / 100));
  return Math.max(1, Math.round((valueAt(s, shareOf(i, SALT.events)) * mean) / meanOf(s)));
}

/** A team space and the counts it is filled to. */
export interface SpaceFill {
  readonly space: Space;
  readonly shape: SpaceShape;
  /** The space's place among every space the fill makes: its words follow from it. */
  readonly n: number;
}

/** A space's items, ready to plan one at a time: the same plan each time, so the times read first are the times written. */
interface SpacePlan {
  readonly f: SpaceFill;
  readonly ids: readonly string[];
  readonly bodies: readonly string[];
  readonly roads: number;
  readonly linkShare: number;
  readonly members: readonly string[];
  /** Each member's share of the items they hold, as uneven as the spread; even with none. */
  readonly holds: readonly number[];
  /** Each item's parent, by its place in the space, or -1; and how deep it sits under roadmap items. */
  readonly parents: Int32Array;
  readonly levels: Uint8Array;
  readonly reach: { readonly work: ReturnType<typeof paths>; readonly road: ReturnType<typeof paths> };
}

/** One item, ready to live its life. */
interface Planning {
  readonly id: string;
  readonly plan: ItemPlan;
  readonly def: KindDef;
  readonly reach: ReturnType<typeof paths>;
}

/** A space's items: roadmap items first, the work under them linked part-of one in the share the shape's links give. */
function spacePlan(f: SpaceFill, shape: Shape, totalItems: number): SpacePlan {
  const s = f.shape;
  const roads = Math.max(s.items ? 1 : 0, Math.round(s.items / 10));
  const linkShare = Math.min(1, (shape.links * (s.items / totalItems)) / Math.max(1, s.items - roads));
  const members = f.space.members.map((p) => p.id);
  const sp = shape.spreads;
  const { parents, levels } = treeOf(s.items, roads, linkShare, sp);
  return {
    f,
    ids: Array.from({ length: s.items }, () => randomId()),
    bodies: Array.from({ length: s.items }, () => randomId()),
    roads,
    linkShare,
    members,
    holds: sp?.itemsPerOwner ? weightsOf(sp.itemsPerOwner, members.length) : [],
    parents,
    levels,
    reach: { work: paths(f.space.work.def), road: paths(f.space.road.def) },
  };
}

/**
 * Which item each work item is part of. The share the shape's links give
 * have a parent; with spreads, a roadmap item takes parts as unevenly as
 * the hub's parents do, and a part sits as deep as the hub's items do,
 * under a work item one level up.
 */
function treeOf(items: number, roads: number, linkShare: number, sp: Spreads | undefined): { parents: Int32Array; levels: Uint8Array } {
  const parents = new Int32Array(items).fill(-1);
  const levels = new Uint8Array(items);
  const byLevel: number[][] = [Array.from({ length: roads }, (_, i) => i)];
  const roadWeights = sp?.partsPerParent ? weightsOf(sp.partsPerParent, roads) : [];
  for (let i = roads; i < items; i++) {
    if (!roads || (i * 13) % 100 >= linkShare * 100) continue;
    let level = sp?.depth ? Math.max(1, Math.round(valueAt(sp.depth, shareOf(i, SALT.depth)))) : 1;
    while (level > 1 && !byLevel[level - 1]?.length) level--;
    const under = byLevel[level - 1]!;
    const u = shareOf(i, SALT.parent);
    parents[i] = level === 1 ? (roadWeights.length ? pick(roadWeights, u) : i % roads) : under[Math.floor(u * under.length)]!;
    levels[i] = level;
    (byLevel[level] ??= []).push(i);
  }
  return { parents, levels };
}

/** Item `i` of a space, with its text at `textBytes`. */
function planOf(sp: SpacePlan, i: number, shape: Shape, now: number, textBytes: number): Planning {
  const { space, shape: s, n } = sp.f;
  const owner = (k: number): string => sp.members[(k * 7) % sp.members.length]!;
  const holder = sp.holds.length ? sp.members[pick(sp.holds, shareOf(n * 100003 + i, SALT.owner))]! : owner(i);
  const textScale = shape.spreads?.bodyBytes && meanOf(shape.spreads.bodyBytes) > 0 ? valueAt(shape.spreads.bodyBytes, shareOf(n * 100003 + i, SALT.text)) / meanOf(shape.spreads.bodyBytes) : 1;
  const road = i < sp.roads;
  const kind = road ? space.road : space.work;
  const text = body(i, Math.round(shape.textBytes * textScale));
  const labels: Record<string, LabelValue> = Object.fromEntries(Object.entries(checkLabels(kind.def, {})).filter((e): e is [string, LabelValue] => e[1] !== null));
  landsIn(kind.def, labels, text, false);
  const parent = sp.parents[i]! >= 0 ? sp.ids[sp.parents[i]!] : undefined;
  const plan: ItemPlan = {
    i,
    key: `${space.work.prefix}-${i + 1}`,
    number: i + 1,
    title: title(n * 100003 + i),
    kindId: kind.id,
    workspaceId: space.id,
    series: space.series,
    scope: space.program,
    bodyId: sp.bodies[i]!,
    body: text,
    labels,
    askerId: owner(i + 3),
    ownerId: holder,
    members: sp.members,
    want: eventsFor(s, i, shape.spreads),
    ...(parent ? { parent } : {}),
    filed: filedAt(i, s.items, now),
    now,
    noteShare: shape.noteShare,
    textBytes: Math.round(textBytes * textScale),
  };
  return { id: sp.ids[i]!, plan, def: kind.def, reach: road ? sp.reach.road : sp.reach.work };
}

/** Draws `n` positions from the feed's sequence, in the order it gives them. */
async function draw(db: Db, n: number): Promise<Float64Array> {
  const out = new Float64Array(n);
  for (let at = 0; at < n; ) {
    const row = (await db.query<{ p: string }>("select string_agg(nextval('item_events_position_seq')::text, ',') as p from generate_series(1, $1)", [Math.min(DRAW, n - at)]))[0]!;
    for (const p of row.p.split(',')) out[at++] = Number(p);
  }
  return out.sort();
}

/** Spaces in runs of at most GROUP_EVENTS events, so a fill of any size holds one run's times at once. */
function groups(fills: readonly SpaceFill[]): SpaceFill[][] {
  const out: SpaceFill[][] = [[]];
  let events = 0;
  for (const f of fills) {
    if (events && events + f.shape.events > GROUP_EVENTS) {
      out.push([]);
      events = 0;
    }
    out[out.length - 1]!.push(f);
    events += f.shape.events;
  }
  return out.filter((g) => g.length);
}

/**
 * Writes every space's items and their events. Within each run of spaces,
 * each event's position follows its time. Answers how many items and
 * events it wrote.
 */
export async function fillItems(db: Db, org: string, fills: readonly SpaceFill[], shape: Shape, log: (line: string) => void): Promise<{ items: number; events: number }> {
  const now = Date.now();
  const totalItems = fills.reduce((n, f) => n + f.shape.items, 0) || 1;
  const all = { items: 0, events: 0 };
  for (const group of groups(fills)) {
    const made = await fillGroup(db, org, group.map((f) => spacePlan(f, shape, totalItems)), shape, now, log);
    all.items += made.items;
    all.events += made.events;
  }
  return all;
}

async function fillGroup(db: Db, org: string, spaces: readonly SpacePlan[], shape: Shape, now: number, log: (line: string) => void): Promise<{ items: number; events: number }> {
  // Each item as its space and its place in it.
  const count = spaces.reduce((n, sp) => n + sp.ids.length, 0);
  const spaceOf = new Uint32Array(count);
  const indexOf = new Uint32Array(count);
  for (let k = 0, s = 0; s < spaces.length; s++) for (let i = 0; i < spaces[s]!.ids.length; i++, k++) [spaceOf[k], indexOf[k]] = [s, i];
  const plan = (k: number, textBytes: number): Planning => planOf(spaces[spaceOf[k]!]!, indexOf[k]!, shape, now, textBytes);
  // First the times alone: every event's place in the feed follows from them.
  const first = new Uint32Array(count + 1);
  const times: number[] = [];
  for (let k = 0; k < count; k++) {
    const p = plan(k, 0);
    for (const e of lifeOf(p.plan, p.def, p.reach)) times.push(e.at);
    first[k + 1] = times.length;
  }
  const at = Float64Array.from(times);
  times.length = 0;
  const order = new Uint32Array(at.length).map((_, k) => k).sort((a, b) => at[a]! - at[b]! || a - b);
  const rank = new Uint32Array(at.length);
  order.forEach((e, k) => (rank[e] = k));
  log(`fill: ${count} items, ${at.length} events planned`);
  const positions = await draw(db, at.length);
  if (at.length) await makeMonths(db, [new Date(at[order[0]!]!).toISOString(), new Date(at[order[at.length - 1]!]!).toISOString()]);
  let done = 0;
  // Each level goes in before the one under it, so an item that is part of another finds it there.
  const levelOf = (k: number): number => spaces[spaceOf[k]!]!.levels[indexOf[k]!]!;
  const runs: number[][] = [];
  for (let k = 0; k < count; k++) (runs[levelOf(k)] ??= []).push(k);
  for (const run of runs.filter((r) => r?.length)) await inTurn(chunks(run, ITEMS_AT_ONCE), WRITERS, async (batch) => {
    const rows = { bodies: [] as Row[], items: [] as Row[], events: [] as Row[], ids: [] as Row[], links: [] as Row[], named: [] as Row[] };
    for (const k of batch) {
      const p = plan(k, shape.textBytes);
      const lived = lifeOf(p.plan, p.def, p.reach);
      const state = write(rows, org, p.id, p.plan.kindId, lived, (j) => positions[rank[first[k]! + j]!]!);
      rows.bodies.push({ id: p.plan.bodyId, item_id: state.id, text: p.plan.body, created_at: state.createdAt });
      const values = rowOf(state, openIn(p.plan.body, state.ticks));
      rows.items.push(Object.fromEntries(ITEM_COLUMNS.map((c, n) => [c, values[n]])));
      // Who it names, each once, as the hub writes them.
      const named = new Map(namedBy(p.def, state, NO_MEMBERS).map((n) => [`${n.kind}:${n.id}:${n.why}`, n]));
      for (const n of named.values()) rows.named.push({ item_id: state.id, subject_kind: n.kind, subject_id: n.id, why: n.why });
      for (const l of state.links) rows.links.push({ item_id: state.id, rel: l.rel, target: l.target, share: l.share ?? null });
    }
    await db.transaction(async (tx) => {
      for (const c of chunks(rows.bodies, 5_000)) await insert(tx, 'item_bodies', c);
      // An item's search words are the hub's own expression, over the body just written.
      for (const c of chunks(rows.items, 2_000)) await insert(tx, 'item_rows', c, { search: searchSql('r.title', 'r.key', 'r.labels::jsonb', 'r.body_id') });
      for (const c of chunks(rows.events, 5_000)) await insert(tx, 'item_events', c);
      for (const c of chunks(rows.ids, 5_000)) await insert(tx, 'item_event_ids', c);
      for (const c of chunks(rows.links, 5_000)) await insert(tx, 'item_links', c);
      for (const c of chunks(rows.named, 5_000)) await insert(tx, 'item_named', c);
    });
    done += batch.length;
    if (done % 50_000 < batch.length) log(`fill: ${done} of ${count} items written`);
  });
  return { items: count, events: at.length };
}

/** One item's events as rows, folded into its state by the hub's own fold. */
function write(rows: { events: Row[]; ids: Row[] }, org: string, itemId: string, kindId: string, lived: readonly Planned[], positionOf: (j: number) => number): ItemState {
  let state: ItemState | undefined;
  lived.forEach((e, j) => {
    const id = ulid(e.at);
    const position = positionOf(j);
    const at = new Date(e.at).toISOString();
    rows.events.push({ position, id, org_id: org, item_id: itemId, kind_id: kindId, type: e.data.type, actor_id: e.by.userId, actor_kind: e.by.kind, surface: e.by.surface, at, data: JSON.stringify(e.data), answer: e.answer });
    rows.ids.push({ id, position });
    state = fold(state, { position, id, itemId, at, data: e.data, by: e.by.kind }, org);
  });
  if (!state) throw new Error(`item ${itemId} has no events`);
  return state;
}
