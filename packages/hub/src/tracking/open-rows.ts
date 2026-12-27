/**
 * The open work of some spaces, one row an item, as its reader may see it:
 * what the schedule (schedule.ts) lays out in lanes, and what Orchestrate's
 * map and its List draw (web/orchestrate-work.ts). Read once a request, so
 * a page that draws both pays for it once (VAN-3123).
 */
import { ASIDE } from './zoom-read.ts';
import type { StateClass } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { once } from '../load/loader.ts';
import { reachOf, visibleWhere, type Reach } from './access.ts';
import { OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { horizonSql, READINESS_SQL } from './item-facts.ts';
import type { Readiness } from './facts.ts';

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
  /** The open plan it is in itself, not one above it, unless that plan is put away (VAN-3211: each epic names the plans that hold its work). */
  readonly inPlan?: { readonly key: string; readonly title: string; readonly state: 'draft' | 'running' };
  readonly updated_at: Date;
  readonly created_at: Date;
  /** Its story, bug, or task, and its priority, as written. */
  readonly type: string | null;
  readonly priority: string | null;
  readonly tags: readonly string[];
  /** Its id in the tracker it came from, and who asked for it, by user id. */
  readonly ref: string | null;
  readonly asker: string | null;
  /** What brings it back, for work set aside, and the state it left. */
  readonly until: string | null;
  readonly back: string | null;
  /** Where it stands for a person who wants to start work, by the one rule every list reads (VAN-5084). */
  readonly ready: Readiness;
  /** The reader owns it, or holds it. */
  readonly mine: boolean;
}

/** What a read of open work reads, so a request that wrote one of them reads it again. */
const OPEN_READS = ['items', 'item_rows', 'item_events', 'item_links', 'item_kinds', 'item_facts', 'workspaces', 'grants'];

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
  return once(`open counts\n${p.userId}\n${ids.join(' ')}\n${keys ? keys.join(' ') : '*'}`, [...OPEN_READS, 'open_counts'], async () => {
    const reach = await reachOf(ctx, p);
    // A space the reader holds a role in shows them every item, so its open work is read already counted (models/open-leaves.ts); any other is counted live, under their reach.
    const whole = keys || reach.appKinds ? [] : ids.filter((id) => reach.roles.has(id));
    const live = ids.filter((id) => !whole.includes(id));
    const [kept, counted] = await Promise.all([whole.length ? keptCounts(ctx, whole) : [], live.length ? liveCounts(ctx, reach, p, ids, live, keys) : []]);
    return [...kept, ...counted];
  });
}

/** The kept counts of these spaces, each scope falling back to its space's, a part's too. */
function keptCounts(ctx: AppContext, spaces: readonly string[]): Promise<OpenCount[]> {
  return ctx.dbRead.query<OpenCount>(
    `select c.workspace_id, coalesce(c.scope, w.scope) as scope, c.n,
            (select jsonb_agg(jsonb_build_object('workspace', x ->> 'workspace', 'scope', coalesce(x ->> 'scope', pw.scope))) from jsonb_array_elements(c.parts) x left join workspaces pw on pw.id = x ->> 'workspace') as parts
       from open_counts c join workspaces w on w.id = c.workspace_id where c.workspace_id = any($1::text[]) and c.n > 0`,
    [[...spaces]],
  );
}

/** The open work of the `live` spaces, counted item by item under the reader's reach, with the parts it sees in any of `spaces`. */
async function liveCounts(ctx: AppContext, reach: Reach, p: Principal, spaces: readonly string[], live: readonly string[], keys: readonly string[] | null): Promise<OpenCount[]> {
  const head = keys ? [p.orgId, spaces, live, p.userId, keys] : [p.orgId, spaces, live];
  const vis = visibleWhere(reach, head.length + 1);
  // What the reader owns, holds, or is asked is found by its own index, never by reading every open item of the spaces and keeping a few.
  const theirs = keys
    ? `and i.id in (select x.id from items x where x.org_id = $1 and x.owner_kind = 'user' and x.owner_id = $4
         union select x.id from items x where x.holders ? $4 union select x.id from items x where x.org_id = $1 and x.key = any($5::text[]))`
    : '';
  return ctx.dbRead.query<OpenCount>(
    `with its as materialized (
       select i.id, i.parent_id, i.workspace_id, coalesce(i.scope, w.scope) as scope
         from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
        where ${openWhere(vis.sql)} ${theirs}),
     parts as (select parent_id, jsonb_agg(distinct jsonb_build_object('workspace', workspace_id, 'scope', scope)) as parts from its where parent_id is not null group by 1)
     select its.workspace_id, its.scope, count(*)::int as n, parts.parts from its left join parts on parts.parent_id = its.id where its.workspace_id = any($3::text[]) group by 1, 2, 4`,
    [...head, ...vis.params],
  );
}

/** The open work of these spaces: its claims, its waits, and what it frees are each read once for the whole set, never once an item. */
export async function openRows(ctx: AppContext, p: Principal, spaces: readonly string[]): Promise<readonly OpenRow[]> {
  if (!spaces.length) return [];
  const ids = [...new Set(spaces)].sort();
  return once(`open rows\n${p.userId}\n${ids.join(' ')}`, OPEN_READS, async () => {
    const reach = await reachOf(ctx, p);
    const vis = visibleWhere(reach, 4);
    const rows = await ctx.dbRead.query<Read>(
      `with its as materialized (
         select i.id, i.key, i.title, i.labels ->> 'short' as short, i.state, i.class, i.labels ->> 'size' as size, ${horizonSql('i')} as horizon, i.parent_id,
                w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, i.kind_id, case when i.claim_until > now() then i.claim_run end as claim_run,
                i.holders <> '[]'::jsonb as held, jsonb_array_length(i.questions) > 0 as asked, i.updated_at, i.created_at,
                i.labels ->> 'type' as type, i.labels ->> 'priority' as priority, i.tags, i.ref, i.asker_id as asker, i.labels ->> 'shelf' as until, i.entered_from as back, ${READINESS_SQL} as ready,
                ${MINE} is true as mine, i.plan_id
           from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id
          where ${openWhere(vis.sql)}),
       claims as (select its.id as item_id, (select max(c.at) from item_events c where c.item_id = its.id and c.type = 'claimed') as at from its where its.claim_run is not null),
       waits as (select l.item_id, array_agg(${WAIT_NAME}) as names from ${WAIT_LINKS} l where l.item_id in (select id from its) and ${OPEN_WAIT} group by 1),
       frees as (select l.target, count(*)::int as n from item_links l join items x on x.id = l.item_id join item_kinds xk on xk.id = x.kind_id
                  where l.target in (select id from its) and l.rel = 'waits-on' and x.class in ('not-started', 'in-progress') and coalesce(xk.root, '') <> 'order' group by 1)
       select its.*, claims.at as claimed_at, waits.names as waits, coalesce(frees.n, 0) as frees
         from its left join claims on claims.item_id = its.id left join waits on waits.item_id = its.id left join frees on frees.target = its.id`,
      [p.orgId, ids, p.userId, ...vis.params],
    );
    return withPlans(ctx, rows, reach);
  });
}

/** A row as read, with its own plan by id: the plan it falls in is found after, from the rows read. */
type Read = Omit<OpenRow, 'plan'> & { readonly plan_id: string | null };

interface Up {
  readonly parent_id: string | null;
  readonly plan_id: string | null;
}

/** The most steps up from an item to the plan an item above it is planned in. */
const PLAN_DEPTH = 8;

/**
 * Each row with the key of the plan it falls in: its own, or the nearest
 * planned item's above it. The steps up are taken in the rows read, since
 * open work's parents are almost always open work of the same spaces; the
 * few above them that are not, and the plans' keys, come in one read after.
 */
async function withPlans(ctx: AppContext, rows: readonly Read[], reach: Reach): Promise<OpenRow[]> {
  const known = new Map<string, Up>(rows.map((r) => [r.id, r]));
  const planOf = (id: string, missing?: Set<string>): string | null | undefined => {
    let at: string | null = id;
    for (let d = 0; at && d <= PLAN_DEPTH; d++) {
      const up = known.get(at);
      if (!up) {
        missing?.add(at);
        return undefined;
      }
      if (up.plan_id) return up.plan_id;
      at = up.parent_id;
    }
    return null;
  };
  const missing = new Set<string>();
  const plans = new Set<string>();
  for (const r of rows) {
    const plan = planOf(r.id, missing);
    if (plan) plans.add(plan);
  }
  for (const r of rows) if (r.plan_id) plans.add(r.plan_id);
  const keys = new Map<string, string>();
  const open = new Map<string, NonNullable<OpenRow['inPlan']>>();
  if (missing.size || plans.size) {
    // The items above the rows that were not read, step by step by key, and every plan's key.
    const seen = visibleWhere(reach, 3);
    const read = await ctx.dbRead.query<{ id: string; parent_id: string | null; plan_id: string | null; key: string | null; title: string | null; class: string | null; aside: boolean | null; seen: boolean | null }>(
      `with recursive up(id, parent_id, plan_id, d) as (
         select x.id, x.parent_id, x.plan_id, 0 from items x where x.id = any($1::text[])
         union all select p.id, p.parent_id, p.plan_id, up.d + 1 from up cross join lateral (select p.id, p.parent_id, p.plan_id from items p where p.id = up.parent_id offset 0) p
          where up.plan_id is null and up.d < ${PLAN_DEPTH})
       select id, parent_id, plan_id, null::text as key, null::text as title, null::text as class, null::boolean as aside, null::boolean as seen from up
       union all select i.id, null, null, i.key, i.title, i.class, ${ASIDE}, ${seen.sql} from items i join item_kinds k on k.id = i.kind_id where i.id = any($2::text[]) or i.id in (select plan_id from up)`,
      [[...missing], [...plans], ...seen.params],
    );
    for (const r of read) {
      if (r.key !== null) {
        keys.set(r.id, r.key);
        if (r.seen && !r.aside && (r.class === 'not-started' || r.class === 'in-progress')) open.set(r.id, { key: r.key, title: r.title ?? r.key, state: r.class === 'in-progress' ? 'running' : 'draft' });
      } else known.set(r.id, r);
    }
  }
  // Each row as read, given its plan: tens of thousands of rows are never copied.
  return rows.map((r) => {
    const plan = planOf(r.id);
    const own = r.plan_id ? open.get(r.plan_id) : undefined;
    return Object.assign(r, { plan: plan ? (keys.get(plan) ?? null) : null }, own ? { inPlan: own } : {});
  });
}
