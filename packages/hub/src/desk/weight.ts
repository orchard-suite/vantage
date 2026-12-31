/**
 * How much work a row on the Desk moves (VAN-5024): the item itself and
 * every open item that waits on it, at any depth along waits-on links,
 * each counted by how urgent its horizon or priority says it is, and the
 * nearest open milestone any of them works toward. A proposed record moves
 * the open items that name it as their decision. It is read in one batch
 * for the whole queue, only over items the reader may see, and never kept.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { blended, reachOf, visibleWhere } from '../tracking/access.ts';
import { itemLink } from '../text/links.ts';
import { urgencyOf } from './words.ts';
import { horizonRule } from '../tracking/horizon.ts';

export { urgencyOf } from './words.ts';

/** How deep the chain of waits-on links is followed. */
const DEPTH = 6;
/** The most freed items a row carries for its stage's chain. */
export const CHAIN_MAX = 8;


/** One open item a row frees, for the stage's chain. */
export interface Freed {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  /** 1 waits on the row's item itself, 2 on one of those, and so on. */
  readonly depth: number;
  /** Its horizon, or else its priority, as the label says it. */
  readonly urgency: string | null;
}

export interface Milestone {
  readonly key: string;
  readonly title: string;
  readonly url: string;
  /** The day it is due, `YYYY-MM-DD`. */
  readonly date: string;
}

export interface Weight {
  /** The item and what it frees, each by its urgency. */
  readonly score: number;
  /** How many open items it frees. */
  readonly frees: number;
  /** The first of them, nearest first, then most urgent. */
  readonly freed: readonly Freed[];
  /** The most urgent word among the item and what it frees, or null when none says one. */
  readonly urgency: string | null;
  /** The soonest open milestone with a date that the item or what it frees works toward. */
  readonly milestone: Milestone | null;
}

/** A weight for a row with nothing behind it: a mention, an approval from another system. */
export const NO_WEIGHT: Weight = { score: 0, frees: 0, freed: [], urgency: null, milestone: null };

interface Reached {
  readonly seed: string;
  readonly id: string;
  readonly depth: number;
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly urgency: string | null;
}

/** The word that says how urgent an item is: its horizon, else its priority. The horizon is read by its rule, from the items alone, so the Inbox's version still says when it changed; `offset 0` has it worked out once for its two uses. */
const URGENCY_SQL = `(select coalesce(nullif(u.h, 'later'), i.labels ->> 'priority', u.h) from (select ${horizonRule('i')} as h offset 0) u)`;

/** The most urgent of two words; the first wins a tie. */
const moreUrgent = (a: string | null, b: string | null): string | null => (b && (!a || urgencyOf(b) > urgencyOf(a)) ? b : a);

/** Folds what each seed reached into its weight. */
export function weighReached(seeds: readonly string[], reached: readonly Reached[], milestones: ReadonlyMap<string, Milestone>, urls: (workspace: string, key: string) => string): Map<string, Weight> {
  const by = new Map<string, Reached[]>(seeds.map((s) => [s, []]));
  for (const r of reached) by.get(r.seed)?.push(r);
  const out = new Map<string, Weight>();
  for (const [seed, rows] of by) {
    // A record is no item, so it has no row of its own: it weighs only what names it.
    const self = rows.find((r) => r.depth === 0);
    const freed = rows.filter((r) => r.depth > 0).sort((a, b) => a.depth - b.depth || urgencyOf(b.urgency) - urgencyOf(a.urgency) || a.key.localeCompare(b.key, 'en', { numeric: true }));
    const urgency = freed.reduce<string | null>((u, r) => moreUrgent(u, r.urgency), self?.urgency ?? null);
    const due = rows.map((r) => milestones.get(r.id)).filter((m): m is Milestone => !!m).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
    out.set(seed, {
      score: rows.reduce((n, r) => n + urgencyOf(r.urgency), 0),
      frees: freed.length,
      freed: freed.slice(0, CHAIN_MAX).map((r) => ({ key: r.key, title: r.title, url: urls(r.workspace, r.key), depth: r.depth, urgency: r.urgency })),
      urgency,
      milestone: due,
    });
  }
  return out;
}

/**
 * The weight of each item, by its key, and of each proposed record, by its
 * id: what it frees among the items the reader may see, and the nearest
 * milestone they work toward. Two reads, however many rows the Desk holds.
 */
export async function weighRows(ctx: AppContext, p: Principal, itemKeys: readonly string[], recordIds: readonly string[]): Promise<Map<string, Weight>> {
  if (!itemKeys.length && !recordIds.length) return new Map();
  // The Desk is the reader's own: what a row frees counts in their own reach (VAN-3132).
  const reach = blended(await reachOf(ctx, p));
  const vis = visibleWhere(reach, 4);
  // A record's seeds are the open items that name it as their decision; each then frees what waits on it.
  const reached = await ctx.dbRead.query<Reached>(
    `with recursive seeds(seed, id, depth) as (
        select i.key, i.id, 0 from items i where i.org_id = $3 and i.key = any($1::text[])
        union all
        select l.target, l.item_id, 1 from item_links l where l.rel = 'decision' and l.target = any($2::text[])
      ),
      down(seed, id, depth) as (
        select seed, id, depth from seeds
        union
        select d.seed, l.item_id, d.depth + 1 from down d join item_links l on l.target = d.id and l.rel = 'waits-on' where d.depth < ${DEPTH}
      )
      select d.seed, i.id, min(d.depth)::int as depth, i.key, i.title, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace, ${URGENCY_SQL} as urgency
        from down d join items i on i.id = d.id join item_kinds k on k.id = i.kind_id
       where i.org_id = $3 and (d.depth = 0 or (i.class not in ('done', 'parked') and coalesce(k.root, '') <> 'order')) and ${vis.sql}
       group by d.seed, i.id, i.key, i.title, i.workspace_id, i.labels, i.kind_id, i.plan_id`,
    [itemKeys, recordIds, p.orgId, ...vis.params],
  );
  const ids = [...new Set(reached.map((r) => r.id))];
  const seen = visibleWhere(reach, 3);
  const towards = ids.length
    ? await ctx.dbRead.query<{ item_id: string; key: string; title: string; workspace: string; date: string }>(
        `select l.item_id, i.key, i.title, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace, i.labels ->> 'date' as date
           from item_links l join items i on i.id = l.target
          where l.rel = 'toward' and l.item_id = any($1::text[]) and i.org_id = $2 and i.class not in ('done', 'parked') and i.labels ->> 'date' is not null and ${seen.sql}`,
        [ids, p.orgId, ...seen.params],
      )
    : [];
  const milestones = new Map<string, Milestone>();
  for (const t of towards) {
    const had = milestones.get(t.item_id);
    if (!had || t.date < had.date) milestones.set(t.item_id, { key: t.key, title: t.title, url: itemLink(ctx, t.workspace, t.key), date: t.date });
  }
  return weighReached([...itemKeys, ...recordIds], reached, milestones, (w, k) => itemLink(ctx, w, k));
}
