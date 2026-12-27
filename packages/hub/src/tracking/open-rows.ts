/**
 * The open work of some spaces, one row an item, as its reader may see it:
 * what the schedule (schedule.ts) lays out in lanes, and what Orchestrate's
 * map and its List draw (web/orchestrate-work.ts). Read once a request, so
 * a page that draws both pays for it once (VAN-3123).
 */
import type { StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { reachOf, visibleWhere } from './access.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';

/** The kinds whose items are work a builder takes: not an order, a plan, a person's task, a goal, a date, or a card the hub raised. */
export const WORK_ROOT = "coalesce(k.root, '') not in ('order', 'plan', 'task', 'goal', 'milestone', 'insight', 'proposal', 'risk')";

export interface OpenRow {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly short: string | null;
  readonly state: string;
  readonly class: StateClass;
  readonly size: string | null;
  readonly horizon: string | null;
  readonly parent_id: string | null;
  readonly workspace: string;
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly kind_id: string;
  readonly claim_run: string | null;
  readonly claimed_at: Date | null;
  readonly held: boolean;
  readonly asked: boolean;
  readonly waits: string[] | null;
  readonly frees: number;
  readonly plan: string | null;
  readonly updated_at: Date;
  /** The reader owns it, or holds it. */
  readonly mine: boolean;
}

/** What a read of open work reads, so a request that wrote one of them reads it again. */
const OPEN_READS = ['items', 'item_rows', 'item_events', 'item_links', 'item_kinds', 'workspaces', 'grants'];

const MINE = "((i.owner_kind = 'user' and i.owner_id = $3) or i.holders ? $3)";
/** The open work of some spaces: the organization is $1, the spaces $2, and the reader $3. */
const openWhere = (visible: string): string => `i.org_id = $1 and i.workspace_id = any($2::text[]) and i.class in ('not-started', 'in-progress') and ${WORK_ROOT} and ${visible}`;

/** Open items that stand alike: in one space and scope, with open parts in the same places. */
export interface OpenCount {
  readonly workspace_id: string;
  readonly scope: string | null;
  readonly n: number;
  /** Where their open parts are; none has no part. */
  readonly parts: readonly { readonly workspace: string; readonly scope: string | null }[] | null;
}

/** How much open work these spaces hold, for a page that only counts it: never a row an item. `only` keeps what the reader owns or holds, and the keys it names. */
export async function openCounts(ctx: AppContext, p: Principal, spaces: readonly string[], only?: readonly string[]): Promise<readonly OpenCount[]> {
  if (!spaces.length) return [];
  const ids = [...new Set(spaces)].sort();
  const keys = only ? [...new Set(only)].sort() : null;
  return once(`open counts\n${p.userId}\n${ids.join(' ')}\n${keys ? keys.join(' ') : '*'}`, OPEN_READS, async () => {
    // What the reader owns, holds, or is asked is found by its own index, never by reading every open item of the spaces and keeping a few.
    const head = keys ? [p.orgId, ids, p.userId, keys] : [p.orgId, ids];
    const vis = visibleWhere(await reachOf(ctx, p), head.length + 1);
    const theirs = keys
      ? `and i.id in (select x.id from items x where x.org_id = $1 and x.owner_kind = 'user' and x.owner_id = $3
           union select x.id from items x where x.holders ? $3 union select x.id from items x where x.org_id = $1 and x.key = any($4::text[]))`
      : '';
    return ctx.dbRead.query<OpenCount>(
      `with its as materialized (
         select i.id, i.parent_id, i.workspace_id, coalesce(i.scope, w.scope) as scope
           from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
          where ${openWhere(vis.sql)} ${theirs}),
       parts as (select parent_id, jsonb_agg(distinct jsonb_build_object('workspace', workspace_id, 'scope', scope)) as parts from its where parent_id is not null group by 1)
       select its.workspace_id, its.scope, count(*)::int as n, parts.parts from its left join parts on parts.parent_id = its.id group by 1, 2, 4`,
      [...head, ...vis.params],
    );
  });
}

/** The open work of these spaces: its claims, its waits, and what it frees are each read once for the whole set, never once an item. */
export async function openRows(ctx: AppContext, p: Principal, spaces: readonly string[]): Promise<readonly OpenRow[]> {
  if (!spaces.length) return [];
  const ids = [...new Set(spaces)].sort();
  return once(`open rows\n${p.userId}\n${ids.join(' ')}`, OPEN_READS, async () => {
    const vis = visibleWhere(await reachOf(ctx, p), 4);
    return ctx.dbRead.query<OpenRow>(
      `with its as materialized (
         select i.id, i.key, i.title, i.labels ->> 'short' as short, i.state, i.class, i.labels ->> 'size' as size, i.labels ->> 'horizon' as horizon, i.parent_id,
                w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, i.kind_id, case when i.claim_until > now() then i.claim_run end as claim_run,
                i.holders <> '[]'::jsonb as held, jsonb_array_length(i.questions) > 0 as asked, i.updated_at,
                ${MINE} is true as mine,
                (with recursive up(id, parent_id, plan_id, d) as (select i.id, i.parent_id, i.plan_id, 0
                   union all select x.id, x.parent_id, x.plan_id, up.d + 1 from items x join up on x.id = up.parent_id where up.plan_id is null and up.d < 8)
                 select pk.key from up join items pk on pk.id = up.plan_id limit 1) as plan
           from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
          where ${openWhere(vis.sql)}),
       claims as (select c.item_id, max(c.at) as at from item_events c where c.item_id in (select id from its) and c.type = 'claimed' group by 1),
       waits as (select l.item_id, array_agg(${WAIT_NAME}) as names from ${WAIT_LINKS} l where l.item_id in (select id from its) and ${OPEN_WAIT} group by 1),
       frees as (select l.target, count(*)::int as n from item_links l join items x on x.id = l.item_id join item_kinds xk on xk.id = x.kind_id
                  where l.target in (select id from its) and l.rel = 'waits-on' and x.class in ('not-started', 'in-progress') and coalesce(xk.root, '') <> 'order' group by 1)
       select its.*, claims.at as claimed_at, waits.names as waits, coalesce(frees.n, 0) as frees
         from its left join claims on claims.item_id = its.id left join waits on waits.item_id = its.id left join frees on frees.target = its.id`,
      [p.orgId, ids, p.userId, ...vis.params],
    );
  });
}
