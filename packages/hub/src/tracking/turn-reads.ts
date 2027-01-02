/**
 * What the fold of an item's next turn reads beyond the item (VAN-3129,
 * ORC-4026): the items, runs, releases, and records it waits on, who does each step of it,
 * whether a standing delegation covers it, whether it is an orphan, the
 * names it says, when it was claimed or its check last moved it, and its body.
 * The card reads one item at a time; a list (the Desk, the catalog) reads
 * many at once, in the same few queries however many items it holds, so a
 * person who owns a thousand items reads their Desk as fast as one who
 * owns ten. Both answer through the same seam, so they never disagree.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { neighboursOf } from './neighbours.ts';
import { maybe, type Db } from '../db/db.ts';
import { byId, byIds } from '../load/loader.ts';
import { runsWaitedOn, type KeptRun } from '../catalog/runs.ts';
import { recordsWaitedOn, type WaitedRecord } from './record-waits.ts';
import { shipsWaitedOn, type WaitedShip } from './ship-waits.ts';
import { heldNames } from './held.ts';
import { heldOf } from './ground.ts';
import type { SomeLevels } from './steps.ts';
import { keepsDesk } from '../service-desk/roster.ts';
import { stepsFor, stepsOf } from './lanes.ts';
import { anyCovering, anyInForce } from './standing.ts';
import { factWhere, openPartsOf } from './facts.ts';
import { waitsLeft } from './go.ts';
import { ownerLabels } from './owner.ts';
import { bodyOf, people } from './item-turn.ts';
import type { ItemState, Owner } from './state.ts';
import { unmergedIn } from './unmerged.ts';
import { onItem, onItems, type OnItem } from '../sprout/on-item.ts';

type RunWait = { target: string; run: KeptRun | undefined };

export interface TurnReads {
  /** The open items it waits on, by key. */
  waitingOn(item: ItemState): Promise<string[]>;
  runsWaitedOn(item: ItemState): Promise<RunWait[]>;
  recordsWaitedOn(item: ItemState): Promise<WaitedRecord[]>;
  /** The releases and pipelines it waits on that have not ended. */
  shipsWaitedOn(item: ItemState): Promise<WaitedShip[]>;
  /** The waiting decisions that hold it, by name (VAN-0025). */
  heldBy(item: ItemState): Promise<string[]>;
  steps(item: ItemState): Promise<SomeLevels | undefined>;
  /** The day its plan starts by itself, while that is still to come. */
  planDay(item: ItemState): Promise<string | undefined>;
  /** Whether a standing delegation in force covers it. */
  covered(item: ItemState): Promise<boolean>;
  orphan(item: ItemState): Promise<boolean>;
  /** Its parts still open, by key: what is left of it is in them. */
  openParts(item: ItemState): Promise<string[]>;
  /** The commits made for it that are not merged yet (VANW-1456). */
  unmerged(item: ItemState): Promise<string[]>;
  /** Whether its space keeps a service desk, whose queue a request nobody has stands in. */
  desk(item: ItemState): Promise<boolean>;
  /** Owners' labels, by `kind:id`. */
  labels(owners: readonly (Owner | null)[]): Promise<Map<string, string>>;
  people(ids: readonly (string | null)[]): Promise<Map<string, string>>;
  /** When the newest claim on it was made, or the newest move its check kept on its go. */
  newest(item: ItemState, which: 'claim' | 'move'): Promise<string | undefined>;
  body(item: ItemState): Promise<string>;
  /** The conversations that work it now (VAN-5085). */
  talking(item: ItemState): Promise<OnItem[]>;
}

const NEWEST = { claim: "type = 'claimed'", move: "type = 'go-kept' and data ? 'move'" } as const;

const itemWaits = (item: ItemState): string[] => waitsLeft(item).filter((l) => !l.target.includes(':')).map((l) => l.target);

/** What an item's parts and its proof stand on, so a request that wrote one of them reads it again. */
const PART_READS = ['items', 'item_rows', 'item_links', 'item_kinds', 'item_events', 'item_facts', 'item_bodies'];

/** The day each of these plans starts by itself, by id; one that has started, or that a person starts, has none. */
export async function selfDaysIn(db: Db, ids: readonly string[]): Promise<Map<string, string>> {
  const rows = await db.query<{ id: string; day: string }>("select id, labels ->> 'start' as day from items where id = any($1::text[]) and auto is not null and not (auto ? 'ran') and class = 'not-started' and labels ? 'start'", [[...ids]]);
  return new Map(rows.map((r) => [r.id, r.day]));
}

/** Which of these items are orphans. */
async function orphansIn(db: Db, ids: readonly string[]): Promise<Map<string, true>> {
  const rows = await db.query<{ id: string }>(`select i.id from items i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and ${factWhere('orphan')}`, [[...ids]]);
  return new Map(rows.map((r) => [r.id, true]));
}

/** Each of these items' open parts, by key. */
async function openPartsIn(db: Db, ids: readonly string[]): Promise<Map<string, string[]>> {
  const rows = await db.query<{ of: string; key: string }>(`select p.id as of, c.key from unnest($1::text[]) p(id) cross join lateral (${openPartsOf('p.id')}) c order by c.number`, [[...ids]]);
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.of, [...(out.get(r.of) ?? []), r.key]);
  return out;
}

/** One item's reads, each asked by itself and sent with the request's others of its kind; with the reader, what it waits on comes from the items around it, read once for its card (neighbours.ts). */
export function oneByOne(ctx: AppContext, reader?: Principal): TurnReads {
  return {
    async waitingOn(item) {
      const ids = itemWaits(item);
      if (!ids.length) return [];
      if (reader) {
        const out = (await neighboursOf(ctx, reader, item)).out;
        return ids.flatMap((id) => {
          const n = out.get(id);
          return n && !n.discarded && n.class !== 'done' && n.class !== 'parked' ? [n.key] : [];
        }).sort();
      }
      const read = async (all: readonly string[]) => new Map((await ctx.dbRead.query<{ id: string; key: string }>("select id, key from items where id = any($1::text[]) and class not in ('done', 'parked')", [[...all]])).map((r) => [r.id, r.key]));
      return [...(await byIds('open-item', ids, ['items', 'item_rows'], read)).values()].sort();
    },
    runsWaitedOn: (item) => runsWaitedOn(ctx.dbRead, item.orgId, waitsLeft(item)),
    recordsWaitedOn: (item) => recordsWaitedOn(ctx.dbRead, item.orgId, waitsLeft(item)),
    shipsWaitedOn: async (item) => (await shipsWaitedOn(ctx.dbRead, [item.id], waitsLeft(item))).get(item.id) ?? [],
    heldBy: (item) => heldOf(ctx, item.id),
    steps: (item) => stepsOf(ctx.dbRead, item),
    planDay: async (item) => (item.plan && item.class === 'not-started' ? byId('plan-day', item.plan.id, ['items', 'item_rows'], (ids) => selfDaysIn(ctx.dbRead, ids)) : undefined),
    covered: (item) => anyCovering(ctx.dbRead, item),
    orphan: async (item) => (await byId('orphan', item.id, PART_READS, (ids) => orphansIn(ctx.dbRead, ids))) === true,
    openParts: async (item) => (await byId('open-parts', item.id, PART_READS, (ids) => openPartsIn(ctx.dbRead, ids))) ?? [],
    unmerged: async (item) => (await unmergedIn(ctx.dbRead, [item])).get(item.id) ?? [],
    desk: (item) => keepsDesk(ctx.dbRead, item.orgId, item.workspaceId),
    // Names and the body read the primary, as the card always has: a read straight after a write sees it.
    labels: (owners) => ownerLabels(ctx.db, owners),
    people: (ids) => people(ctx, ids),
    async newest(item, which) {
      const r = await maybe<{ at: Date }>(ctx.dbRead, `select at from item_events where item_id = $1 and ${NEWEST[which]} order by position desc limit 1`, [item.id]);
      return r ? new Date(r.at).toISOString() : undefined;
    },
    body: (item) => bodyOf(ctx, item),
    talking: (item) => onItem(ctx.dbRead, item.orgId, item.id),
  };
}

/** Reads what the turns of these items each ask, one statement for each kind: a page that folds more than one turn asks ahead, since each fold asks in its own time. */
export async function turnsAhead(ctx: AppContext, items: readonly ItemState[]): Promise<void> {
  const reads = oneByOne(ctx);
  await Promise.all(items.flatMap((i) => [reads.body(i), reads.talking(i), ...(i.class === 'done' || i.class === 'parked' ? [] : [reads.heldBy(i)])]));
}

/** Many items' reads at once: each kind of read is one query for them all, read before the fold asks. */
export async function allAtOnce(ctx: AppContext, items: readonly ItemState[]): Promise<TurnReads> {
  const db = ctx.dbRead;
  const one = oneByOne(ctx);
  if (!items.length) return one;
  const orgId = items[0]!.orgId;
  const ids = items.map((i) => i.id);
  const links = items.flatMap(waitsLeft);
  const waited = [...new Set(items.flatMap(itemWaits))];
  const plans = [...new Set(items.flatMap((i) => (i.plan && i.class === 'not-started' ? [i.plan.id] : [])))];
  const bodies = items.flatMap((i) => (i.bodyId ? [i.bodyId] : []));
  // The fold asks when a claim was made only of a claimed item, and when its check moved it only of a started item with a move; nothing else is read.
  const asked = { claim: items.filter((i) => i.claim).map((i) => i.id), move: items.filter((i) => i.go?.move).map((i) => i.id) };
  const newest = (which: 'claim' | 'move') => (asked[which].length ? db.query<{ item_id: string; at: Date }>(`select distinct on (item_id) item_id, at from item_events where item_id = any($1::text[]) and ${NEWEST[which]} order by item_id, position desc`, [asked[which]]) : Promise.resolve([]));
  const [open, runs, records, steps, orphans, labels, names, claims, moves, texts, held, talks, ships, standing, parts, unmerged, days] = await Promise.all([
    waited.length ? db.query<{ id: string; key: string }>("select id, key from items where id = any($1::text[]) and class not in ('done', 'parked')", [waited]) : Promise.resolve([]),
    runsWaitedOn(db, orgId, links),
    recordsWaitedOn(db, orgId, links),
    stepsFor(db, items),
    orphansIn(db, ids),
    ownerLabels(db, items.flatMap((i) => [i.owner, ...i.questions.flatMap((q) => q.to)])),
    people(ctx, items.flatMap((i) => [i.askerId, ...i.holders, i.claim?.userId ?? null])),
    newest('claim'),
    newest('move'),
    bodies.length ? db.query<{ id: string; text: string }>('select id, text from item_bodies where id = any($1::text[])', [bodies]) : Promise.resolve([]),
    heldNames(db, ids),
    onItems(db, orgId, ids),
    shipsWaitedOn(db, ids, links),
    anyInForce(db, orgId),
    openPartsIn(db, ids),
    unmergedIn(db, items.filter((i) => i.ticks.length && i.class !== 'done')),
    plans.length ? selfDaysIn(db, plans) : new Map<string, string>(),
  ]);
  const openKey = new Map(open.map((r) => [r.id, r.key]));
  const runBy = new Map(runs.map((r) => [r.target, r]));
  const recordBy = new Map(records.map((r) => [r.target, r]));
  const at = (rows: readonly { item_id: string; at: Date }[]) => new Map(rows.map((r) => [r.item_id, new Date(r.at).toISOString()]));
  const newestBy = { claim: at(claims), move: at(moves) };
  const text = new Map(texts.map((r) => [r.id, r.text]));
  // A standing delegation is read once for each kind in each space, never for each item, and not at all when none is in force.
  const covers = new Map<string, Promise<boolean>>();
  const known = (have: Map<string, string>, want: readonly (string | null)[]) => want.every((w) => !w || have.has(w));
  return {
    waitingOn: async (item) => itemWaits(item).flatMap((id) => (openKey.has(id) ? [openKey.get(id)!] : [])).sort(),
    runsWaitedOn: async (item) => waitsLeft(item).flatMap((l) => (runBy.has(l.target) ? [runBy.get(l.target)!] : [])),
    recordsWaitedOn: async (item) => waitsLeft(item).flatMap((l) => (recordBy.has(l.target) ? [recordBy.get(l.target)!] : [])),
    shipsWaitedOn: async (item) => ships.get(item.id) ?? [],
    heldBy: async (item) => held.get(item.id) ?? [],
    steps: async (item) => steps.get(item.id),
    planDay: async (item) => (item.plan ? days.get(item.plan.id) : undefined),
    covered: (item) => {
      if (!standing) return Promise.resolve(false);
      const key = `${item.workspaceId} ${item.kindId}`;
      if (!covers.has(key)) covers.set(key, anyCovering(db, item));
      return covers.get(key)!;
    },
    orphan: async (item) => orphans.has(item.id),
    openParts: async (item) => parts.get(item.id) ?? [],
    unmerged: async (item) => unmerged.get(item.id) ?? [],
    desk: one.desk,
    labels: async (owners) => (owners.every((o) => !o || labels.has(`${o.kind}:${o.id}`)) ? labels : one.labels(owners)),
    people: async (want) => (known(names, want) ? names : one.people(want)),
    newest: async (item, which) => newestBy[which].get(item.id),
    body: async (item) => (item.bodyId ? (text.get(item.bodyId) ?? '') : ''),
    talking: async (item) => talks.get(item.id) ?? [],
  };
}
