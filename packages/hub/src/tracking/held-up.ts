/**
 * What holds up started work (VAN-3211, VAN-3188): each started item that
 * waits is followed down its waits, through the parts of an epic too, to
 * the last thing that holds it. That may be work nobody started, a
 * question, or something else. Work nobody started that holds up started
 * work is a person's move: its owner's, or, where nobody owns it, whoever
 * started the work behind it. The Inbox, Orchestrate, and a plan's page
 * read this one walk, so the hub never asks about the work that waits, and
 * always shows what it waits for.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { reachOf, visibleWhere } from './access.ts';
import { ASKED, UNCLAIMED, WAITS } from './facts.ts';
import { GO_DEPTH, GO_OPEN, NOT_BUILDERS } from './go.ts';
import { STARTED } from './start-beyond.ts';
import { ASIDE } from './zoom-read.ts';

const OPEN = "('not-started', 'in-progress')";

/** A plan as a walk's item names the one it is in. */
export interface HeldPlan {
  readonly key: string;
  readonly title: string;
  readonly runs: boolean;
  /** The person who owns it: a running plan takes work only from their own hand. */
  readonly owner: string | null;
}

/** An open item the walk reached: a started one that waits (`by`), or anything under one. */
export interface WalkItem {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly parent_id: string | null;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly type: string | null;
  readonly size: string | null;
  readonly class: 'not-started' | 'in-progress';
  readonly owner_kind: 'user' | 'team' | null;
  readonly owner_id: string | null;
  /** Who started it, where it is started, waits, and nobody is at it. */
  readonly by: string | null;
  /** Someone started it, or it just joined a running plan, which starts it by itself. */
  readonly started: boolean;
  readonly asked: boolean;
  /** It waits on something open, an item or not. */
  readonly blocked: boolean;
  /** It is work a builder takes. */
  readonly builds: boolean;
  readonly aside: boolean;
  /** The open items it waits on, and its own open parts, by id. */
  readonly next: readonly string[];
  readonly plan: HeldPlan | null;
}

/** The last thing that holds some started work. */
export interface HeldEnd {
  readonly item: WalkItem;
  /** Nobody started it and nothing holds it: starting it is the one act. Else it asks something, or something else moves it. */
  readonly stands: 'unstarted' | 'asks' | 'other';
  /** The started items that wait behind it, by key order. */
  readonly behind: readonly WalkItem[];
  /** The unstarted work between it and those, in the order it can start: each needs a start too. */
  readonly between: readonly WalkItem[];
}

/** The open work under some seeds (`seeds as (select id, by)`, the last of `head`), down their waits and through the parts of an epic. `$1` is the organization and `$2` the kinds no builder takes. */
export const walkSql = (head: string): string => `with recursive ${head},
          far(id) as (select id from seeds
                      union select t.id from far cross join lateral (select l.target as id from item_links l where l.item_id = far.id and l.rel = 'waits-on' union all select c.id from items c where c.parent_id = far.id) x
                              join items t on t.id = x.id and t.class in ${OPEN})
     select i.id, i.key, i.title, i.parent_id, w.slug as workspace, i.workspace_id, i.labels ->> 'type' as type, i.labels ->> 'size' as size, i.class, i.owner_kind, i.owner_id, s.by,
            (${STARTED} or (i.go is null and coalesce(pl.class = 'in-progress', false) and coalesce(k.root, '') <> all($2::text[]))) as started, ${ASKED} as asked, ${WAITS} as blocked, coalesce(k.root, '') <> all($2::text[]) as builds, ${ASIDE} as aside,
            array(select x.id from (select l.target as id from item_links l where l.item_id = i.id and l.rel = 'waits-on' union select c.id from items c where c.parent_id = i.id) x join items t on t.id = x.id and t.class in ${OPEN}) as next,
            case when pl.id is not null then jsonb_build_object('key', pl.key, 'title', pl.title, 'runs', pl.class = 'in-progress', 'owner', case when pl.owner_kind = 'user' then pl.owner_id end) end as plan
       from items i join workspaces w on w.id = i.workspace_id join item_kinds k on k.id = i.kind_id left join seeds s on s.id = i.id left join items pl on pl.id = i.plan_id
      where i.id in (select id from far) order by i.key`;

/** Every started item that waits, and all the open work under it. One read, from the few open gos down. */
export async function heldWalk(db: Db, orgId: string): Promise<WalkItem[]> {
  return db.query<WalkItem>(
    walkSql(`gos as materialized (select g.id, g.go from items g where g.org_id = $1 and ${GO_OPEN} and not coalesce((g.go ->> 'paused')::boolean, false) and not coalesce((g.go ->> 'past')::boolean, false)),
          holds as (select id, go, 0 as depth from gos union all select a.item_id, gos.go, a.depth from gos join item_above a on a.above_id = gos.id where a.depth between 1 and ${GO_DEPTH}),
          seeds as (select distinct on (i.id) i.id, h.go ->> 'by' as by from holds h join items i on i.id = h.id
                     where i.class in ${OPEN} and ${UNCLAIMED} and not ${ASKED} and not coalesce((i.go ->> 'paused')::boolean, false) and not coalesce((i.go ->> 'past')::boolean, false)
                       and not exists (select 1 from items c where c.parent_id = i.id and c.class in ${OPEN})
                       and exists (select 1 from item_links l join items t on t.id = l.target and t.class in ${OPEN} where l.item_id = i.id and l.rel = 'waits-on')
                     order by i.id, h.depth)`),
    [orgId, [...NOT_BUILDERS]],
  );
}

/** Follows each started item that waits to the ends that hold it, the one that holds the most first. Pure. */
export function heldEnds(items: readonly WalkItem[]): HeldEnd[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ends = new Map<string, { behind: Set<string>; between: Map<string, number> }>();
  for (const goal of items) {
    if (goal.by === null) continue;
    // Down every path once: an item seen is never walked again, so a loop of waits ends.
    const seen = new Set<string>();
    const walk = (id: string, path: readonly WalkItem[]): void => {
      const at = byId.get(id);
      if (!at || seen.has(id)) return;
      seen.add(id);
      const last = !at.next.length;
      if (id !== goal.id && (last || at.asked)) {
        const end = ends.get(id) ?? ends.set(id, { behind: new Set(), between: new Map() }).get(id)!;
        end.behind.add(goal.id);
        path.forEach((x, depth) => end.between.set(x.id, Math.max(depth, end.between.get(x.id) ?? 0)));
      }
      // Its parts are what an epic waits for, so an epic is never itself between.
      const own = id !== goal.id && at.builds && !at.started && !at.next.some((n) => byId.get(n)?.parent_id === at.id) ? [...path, at] : path;
      for (const n of at.next) walk(n, own);
    };
    walk(goal.id, []);
  }
  return [...ends]
    .map(([id, e]): HeldEnd => {
      const item = byId.get(id)!;
      const stands = item.asked ? 'asks' : !item.started && item.builds && !item.blocked ? 'unstarted' : 'other';
      return { item, stands, behind: [...e.behind].map((b) => byId.get(b)!), between: [...e.between].sort((a, b) => b[1] - a[1]).map(([b]) => byId.get(b)!) };
    })
    .sort((a, b) => b.behind.length - a.behind.length || a.item.key.localeCompare(b.item.key, 'en', { numeric: true }));
}

/** What an item frees for a person who moves it: the started items behind it, by key. */
export interface Frees {
  readonly behind: readonly string[];
  /** It was set aside on purpose, so no start of other work wakes it. */
  readonly aside?: true;
}

/** Whether starting this end is the person's move: it is theirs, or nobody's and they started work behind it. */
export function theirsToStart(e: HeldEnd, p: Pick<Principal, 'userId' | 'teamIds'>): boolean {
  if (e.stands !== 'unstarted') return false;
  const { owner_kind: kind, owner_id: id } = e.item;
  return kind === 'user' ? id === p.userId : kind === 'team' ? p.teamIds.includes(id!) : e.behind.some((b) => b.by === p.userId);
}

/** The ends the reader may see, each with only the started work they may see behind it. */
export async function seenEnds(ctx: AppContext, p: Principal): Promise<HeldEnd[]> {
  const items = await once(`held-up\n${p.orgId}`, ['item_rows', 'item_links', 'item_above', 'item_kinds', 'workspaces', 'decisions'], () => heldWalk(ctx.dbRead, p.orgId));
  if (!items.length) return [];
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const seen = new Set((await ctx.dbRead.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and ${vis.sql}`, [items.map((i) => i.id), ...vis.params])).map((r) => r.id));
  return heldEnds(items).flatMap((e) => {
    const behind = e.behind.filter((b) => seen.has(b.id));
    return seen.has(e.item.id) && behind.length ? [{ ...e, behind, between: e.between.filter((b) => seen.has(b.id)) }] : [];
  });
}

/** What an item's own page says of started work that is held up. */
export interface HeldUp {
  /** How many started items wait for this one, which nobody started. */
  readonly behind?: number;
  /** The work nobody started that this started one waits for, by key. */
  readonly by?: readonly string[];
}

/** Where one item stands in the started work that is held up, or none. */
export async function heldAt(ctx: AppContext, p: Principal, key: string): Promise<HeldUp | undefined> {
  const idle = (await seenEnds(ctx, p)).filter((e) => e.stands === 'unstarted');
  const behind = idle.find((e) => e.item.key === key)?.behind.length;
  const by = idle.flatMap((e) => (e.behind.some((b) => b.key === key) ? [e.item.key] : []));
  return behind || by.length ? { ...(behind ? { behind } : {}), ...(by.length ? { by } : {}) } : undefined;
}

/** The work nobody started that this person starts to free started work, by its id. */
export async function freesFor(ctx: AppContext, p: Principal): Promise<Map<string, Frees>> {
  return new Map((await seenEnds(ctx, p)).filter((e) => theirsToStart(e, p)).map((e) => [e.item.id, { behind: e.behind.map((b) => b.key), ...(e.item.aside ? { aside: true as const } : {}) }]));
}
