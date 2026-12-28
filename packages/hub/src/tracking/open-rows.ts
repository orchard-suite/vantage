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
import { spaces as spacesOf, type Spaces } from '../shared/facts.ts';
import { reachOf, visibleWhere, type Reach } from './access.ts';
import { CHANGED, OPEN_WAIT, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { horizonSql, KEPT, readinessJoined } from './item-facts.ts';
import type { Readiness } from './facts.ts';

/** The kinds whose items are work a builder takes: not an order, a plan, a person's task, a goal, a date, or a card the hub raised. */
export const WORK_ROOT = "coalesce(k.root, '') not in ('order', 'plan', 'task', 'goal', 'milestone', 'insight', 'proposal', 'risk')";

/** An open item as the schedule lays it out: only what a lane, a card, or the lineup reads, since a wide space holds tens of thousands. */
export interface WorkRow {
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
  /** Its rank, and when it last changed in milliseconds: with its horizon, its place in the lineup (next.ts). */
  readonly rank: string | null;
  readonly changed: number;
}

/** An open item as a page counts, orders, and places it, with none of its words. */
export interface OutlineRow extends Pick<WorkRow, 'id' | 'key' | 'state' | 'class' | 'parent_id' | 'workspace' | 'workspace_id' | 'scope' | 'kind_id' | 'claim_run' | 'held' | 'asked' | 'waits' | 'frees' | 'plan'> {
  readonly updated_at: Date;
  readonly created_at: Date;
  /** Its id in the tracker it came from, and who asked for it, by user id. */
  readonly ref: string | null;
  readonly asker: string | null;
  /** The reader owns it, or holds it. */
  readonly mine: boolean;
}

/** What a page writes of an open item it draws. */
export interface RowWords extends Pick<WorkRow, 'title' | 'short' | 'size' | 'horizon'> {
  /** Its story, bug, or task, and its priority, as written. */
  readonly type: string | null;
  readonly priority: string | null;
  readonly tags: readonly string[];
  /** What brings it back, for work set aside, and the state it left. */
  readonly until: string | null;
  readonly back: string | null;
  /** Where it stands for a person who wants to start work, by the one rule every list reads (VAN-5084). */
  readonly ready: Readiness;
}

/** An open item as a page's list and map draw it. */
export type OpenRow = OutlineRow & RowWords;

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

const HELD = "case when i.claim_until > now() then i.claim_run end as claim_run, nullif(i.holders <> '[]'::jsonb, false) as held, nullif(jsonb_array_length(i.questions) > 0, false) as asked";
const FACTS = 'left join item_facts hf on hf.item_id = i.id';
/** What an outline reads of an item; the reader is $3. */
const OUTLINE = `i.id, i.key, i.state, i.class, i.parent_id, i.workspace_id, i.scope, i.kind_id, ${HELD}, i.plan_id, i.updated_at, i.created_at, i.ref, i.asker_id as asker, ${MINE} is true as mine`;
const HORIZON = `case when hf.horizon is not null and ${KEPT} then hf.horizon else ${horizonSql('i')} end as horizon`;
/** What the schedule reads of an item. */
const WORK = `i.id, i.key, i.title, i.labels ->> 'short' as short, i.state, i.class, i.labels ->> 'size' as size, ${HORIZON}, i.parent_id,
                i.workspace_id, i.scope, i.kind_id, ${HELD}, i.rank, ${CHANGED} as changed, i.plan_id`;
/** What a page writes of an item. */
const WORDS = `i.title, i.labels ->> 'short' as short, i.labels ->> 'size' as size, ${HORIZON}, i.labels ->> 'type' as type, i.labels ->> 'priority' as priority, i.tags,
                i.labels ->> 'shelf' as until, i.entered_from as back, ${readinessJoined('hf')} as ready`;

/** The open work of these spaces, as a list and a map draw it. */
export function openRows(ctx: AppContext, p: Principal, spaces: readonly string[]): Promise<readonly OpenRow[]> {
  return readOnce<readonly OpenRow[]>(ctx, p, spaces, 'open rows', [], (reach, ids) => planned(ctx, p, reach, listedOf(ctx, p, reach, ids)));
}

/** The open work of these spaces, as the schedule lays it out. */
export function workRows(ctx: AppContext, p: Principal, spaces: readonly string[]): Promise<readonly WorkRow[]> {
  return readOnce<readonly WorkRow[]>(ctx, p, spaces, 'work rows', [], (reach, ids) => {
    const vis = visibleWhere(reach, 3);
    return planned(ctx, p, reach, ctx.dbRead.query<Read<WorkRow>>(rowsSql(WORK, FACTS, vis.sql), [p.orgId, ids, ...vis.params]));
  });
}

/** A row of one item's own plan. */
export interface PartRow extends WorkRow {
  /** Neither the item nor under it: open work elsewhere that waits on one of them, or that one of them waits on. */
  readonly outside: boolean;
  /** Somebody started it: it has a go, or a conversation a Start opened. Where its start stands is read only then. */
  readonly pressed: boolean;
}

/**
 * One item, its open parts at any depth, and the open work of the same
 * space on the other end of their waits, as the schedule lays out a row:
 * what a run sheet draws (VAN-3181), read by the parts' own index, never
 * from every open item of the space. Work outside comes only when it is a
 * card of its own, with no open part. A row names no sprint here: a sheet
 * draws none.
 */
export async function partRows(ctx: AppContext, p: Principal, spaces: readonly string[], itemId: string): Promise<readonly PartRow[]> {
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 4);
  const open = openWhere(vis.sql);
  const under = (parent: string): string => `select i.id from items i join item_kinds k on k.id = i.kind_id where i.parent_id = ${parent} and ${open}`;
  const [rows, all] = await Promise.all([
    ctx.dbRead.query<Read<PartRow>>(
      `with recursive under(id) as (
         select i.id from items i join item_kinds k on k.id = i.kind_id where i.id = $3 and ${open}
         union select x.id from under u cross join lateral (${under('u.id')} offset 0) x),
       across as (
         select i.id from items i join item_kinds k on k.id = i.kind_id
          where i.id in (select l.item_id from item_links l where l.rel = 'waits-on' and l.target in (select id from under)
                         union select l.target from item_links l where l.rel = 'waits-on' and l.item_id in (select id from under))
            and i.id not in (select id from under) and ${open}),
       ${itsSql(
         `${WORK}, i.id not in (select id from under) as outside, (i.go is not null or exists (select 1 from sprout_conversations c where c.item_id = i.id and c.works = 'start' and c.settled_at is null)) as pressed`,
         FACTS,
         'i.id in (select id from under union all select a.id from across a where not exists (' + under('a.id') + '))',
       )}`,
      [p.orgId, [...new Set(spaces)].sort(), itemId, ...vis.params],
    ),
    spacesOf(ctx.dbRead, p.orgId),
  ]);
  return rows.map((r) => ({ ...r, ...told(r, all), plan: null }));
}

/** The open work of some spaces as a page opens on it. */
export interface FirstRows {
  readonly rows: readonly OutlineRow[];
  /** The same rows with their words, where there are few enough to read whole. */
  readonly whole?: readonly OpenRow[];
}

/** The open work of these spaces for a page that opens on its first rows: whole up to `most` items, and past them an outline of each, whose words `wordsOf` reads for the ones it draws. Both reads go in one trip, and the database answers the whole one with nothing where there is too much. */
export function openFirst(ctx: AppContext, p: Principal, spaces: readonly string[], most: number): Promise<FirstRows> {
  return readOnce<FirstRows>(ctx, p, spaces, `open first ${most}`, { rows: [] }, async (reach, ids) => {
    const vis = visibleWhere(reach, 4);
    const few = `(select count(*) from (select 1 from items g where g.org_id = $1 and g.workspace_id = any($2::text[]) and g.class in ('not-started', 'in-progress') limit $4::int + 1) g) <= $4::int`;
    const [outline, all] = await Promise.all([ctx.dbRead.query<Read<OutlineRow>>(rowsSql(OUTLINE, '', vis.sql), [p.orgId, ids, p.userId, ...vis.params]), listedOf(ctx, p, reach, ids, few, [most])]);
    if (!all.length) return { rows: await planned<OutlineRow>(ctx, p, reach, outline) };
    const whole = await planned<OpenRow>(ctx, p, reach, all);
    return { rows: whole, whole };
  });
}

/** The words of these items, by id; one the reader may no longer see has none. */
export async function wordsOf(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<ReadonlyMap<string, RowWords>> {
  if (!ids.length) return new Map();
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.dbRead.query<RowWords & { id: string }>(`select i.id, ${WORDS} from items i join item_kinds k on k.id = i.kind_id ${FACTS} where i.org_id = $1 and i.id = any($2::text[]) and ${vis.sql}`, [p.orgId, [...ids], ...vis.params]);
  return new Map(rows.map((r) => [r.id, r]));
}

/** Open work with its words, narrowed by `where`, whose own parameters start at $4. */
function listedOf(ctx: AppContext, p: Principal, reach: Reach, spaces: readonly string[], where?: string, params: readonly unknown[] = []): Promise<Read<OpenRow>[]> {
  const vis = visibleWhere(reach, 4 + params.length);
  return ctx.dbRead.query<Read<OpenRow>>(rowsSql(`${OUTLINE}, ${WORDS}`, FACTS, where ? `${vis.sql} and ${where}` : vis.sql), [p.orgId, spaces, p.userId, ...params, ...vis.params]);
}

/** A read of some spaces' open work under the reader's reach, once a request; `none` is the answer of no space. */
function readOnce<T>(ctx: AppContext, p: Principal, spaces: readonly string[], name: string, none: T, read: (reach: Reach, spaces: readonly string[]) => Promise<T>): Promise<T> {
  if (!spaces.length) return Promise.resolve(none);
  const ids = [...new Set(spaces)].sort();
  return once(`${name}\n${p.userId}\n${ids.join(' ')}`, OPEN_READS, async () => read(await reachOf(ctx, p), ids));
}

/** The open work of some spaces, as `columns` say. */
const rowsSql = (columns: string, joins: string, visible: string): string => `with ${itsSql(columns, joins, openWhere(visible))}`;

/** The items `where` keeps, as the last parts of a statement that starts with `with`: as `columns` say, with their claims, their waits, and what they free, each read once for the whole set, never once an item. */
const itsSql = (columns: string, joins: string, where: string): string =>
  `its as materialized (
     select ${columns}
       from items i join item_kinds k on k.id = i.kind_id ${joins}
      where ${where}),
   claims as (select its.id as item_id, (select max(c.at) from item_events c where c.item_id = its.id and c.type = 'claimed') as at from its where its.claim_run is not null),
   waits as (select l.item_id, array_agg(${WAIT_NAME}) as names from ${WAIT_LINKS} l where l.item_id in (select id from its) and ${OPEN_WAIT} group by 1),
   frees as (select l.target, count(*)::int as n from item_links l join items x on x.id = l.item_id join item_kinds xk on xk.id = x.kind_id
              where l.target in (select id from its) and l.rel = 'waits-on' and x.class in ('not-started', 'in-progress') and coalesce(xk.root, '') <> 'order' group by 1)
   select its.*, claims.at as claimed_at, waits.names as waits, frees.n as frees
     from its left join claims on claims.item_id = its.id left join waits on waits.item_id = its.id left join frees on frees.target = its.id`;

const planned = async <R extends OutlineRow | WorkRow>(ctx: AppContext, p: Principal, reach: Reach, rows: readonly Read<R>[] | Promise<readonly Read<R>[]>): Promise<R[]> => withPlans<R>(ctx, await rows, reach, await spacesOf(ctx.dbRead, p.orgId));

/**
 * A row as read, with its own plan by id: the plan it falls in is found
 * after, from the rows read. What most rows have none of comes as null, and
 * what the process holds of its space is put on here, so tens of thousands
 * of rows cross from the database with only what each one says of its own.
 */
type Read<R extends OutlineRow | WorkRow> = Omit<R, 'plan' | 'workspace' | 'held' | 'asked' | 'frees'> & Pick<WorkRow, 'id' | 'parent_id' | 'scope' | 'workspace_id'> & { readonly plan_id: string | null; readonly held: true | null; readonly asked: true | null; readonly frees: number | null };

/** What a row says once the process's own facts are put on it. */
function told(r: Pick<Read<WorkRow>, 'workspace_id' | 'scope' | 'held' | 'asked' | 'frees'>, spaces: Spaces): Pick<WorkRow, 'workspace' | 'scope' | 'held' | 'asked' | 'frees'> {
  const space = spaces.byId.get(r.workspace_id);
  return { workspace: space?.slug ?? '', scope: r.scope ?? space?.scope ?? null, held: r.held === true, asked: r.asked === true, frees: r.frees ?? 0 };
}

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
async function withPlans<R extends OutlineRow | WorkRow>(ctx: AppContext, rows: readonly Read<R>[], reach: Reach, spaces: Spaces): Promise<R[]> {
  const known = new Map<string, Up>(rows.map((r) => [r.id, r]));
  // The plan each item outside the rows leads up to, and how many steps up it is.
  const leads = new Map<string, { readonly plan: string; readonly d: number }>();
  const planOf = (id: string, missing?: Set<string>): string | null | undefined => {
    let at: string | null = id;
    for (let d = 0; at && d <= PLAN_DEPTH; d++) {
      const up = known.get(at);
      if (!up) {
        missing?.add(at);
        const lead = leads.get(at);
        return lead && d + lead.d <= PLAN_DEPTH ? lead.plan : undefined;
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
  const open = new Map<string, NonNullable<WorkRow['inPlan']>>();
  if (missing.size || plans.size) {
    // The items above the rows that were not read, step by step by key, each answered only where it leads to a plan, and every plan's key.
    const seen = visibleWhere(reach, 3);
    const read = await ctx.dbRead.query<{ id: string; plan_id: string | null; d: number | null; key: string | null; title: string | null; class: string | null; aside: boolean | null; seen: boolean | null }>(
      `with recursive up(start, parent_id, plan_id, d) as (
         select x.id, x.parent_id, x.plan_id, 0 from items x where x.id = any($1::text[])
         union all select up.start, p.parent_id, p.plan_id, up.d + 1 from up cross join lateral (select p.parent_id, p.plan_id from items p where p.id = up.parent_id offset 0) p
          where up.plan_id is null and up.d < ${PLAN_DEPTH})
       select start as id, plan_id, d, null::text as key, null::text as title, null::text as class, null::boolean as aside, null::boolean as seen from up where plan_id is not null
       union all select i.id, null, null, i.key, i.title, i.class, ${ASIDE}, ${seen.sql} from items i join item_kinds k on k.id = i.kind_id where i.id = any($2::text[]) or i.id in (select plan_id from up)`,
      [[...missing], [...plans], ...seen.params],
    );
    for (const r of read) {
      if (r.key === null) leads.set(r.id, { plan: r.plan_id!, d: r.d ?? 0 });
      else {
        keys.set(r.id, r.key);
        if (r.seen && !r.aside && (r.class === 'not-started' || r.class === 'in-progress')) open.set(r.id, { key: r.key, title: r.title ?? r.key, state: r.class === 'in-progress' ? 'running' : 'draft' });
      }
    }
  }
  // Each row as read, given its plan: tens of thousands of rows are never copied.
  return rows.map((r) => {
    const plan = planOf(r.id);
    const own = r.plan_id ? open.get(r.plan_id) : undefined;
    return Object.assign(r, told(r, spaces), { plan: plan ? (keys.get(plan) ?? null) : null }, own ? { inPlan: own } : {}) as unknown as R;
  });
}
