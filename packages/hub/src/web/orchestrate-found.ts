/**
 * What a filter of Orchestrate finds (VAN-3180): the rows the page holds
 * that it keeps, and, read apart, what it found that is no open row there:
 * an epic itself, work that is done, and the cards the machines raised.
 * Those come newest first, a screenful at a time, with how many more there
 * are, so a filter on a tag never sends a year of shipped work.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { itemWhere } from '../tracking/where.ts';
import { compileQuery } from '../tracking/query-compile.ts';
import type { ParsedQuery } from '../tracking/query.ts';
import { rootsSql, type Roots } from '../tracking/open-rows.ts';
import { READINESS_SQL } from '../tracking/item-facts.ts';
import type { Readiness } from '../tracking/facts.ts';
import { builderTakes } from '../tracking/go.ts';
import { rootOf, type KindRow } from '../tracking/kinds.ts';
import { dayOf } from '../day.ts';
import { isRequest } from '../tracking/risk.ts';
import { startedOn } from '../tracking/started.ts';
import { startedText } from './go-words.ts';
import { itemHref } from './item-href.ts';
import { leavesAside } from './orchestrate-filter.ts';
import type { OrchestrateWork, WorkRow, WorkState } from './orchestrate-work-model.ts';

/** The most rows read apart for one filter, and once the reader asks for the rest. */
export const APART_ROWS = 200;
export const APART_ALL = 2000;

const STATE: Readonly<Record<Readiness, WorkState>> = { ready: 'ready', blocked: 'waiting', moving: 'building', incoming: 'waiting', aside: 'aside', done: 'aside' };

export interface Find {
  readonly spaces: readonly string[];
  readonly query: string;
  /** The keys the page draws already, and the epics above them. */
  readonly drawn: ReadonlySet<string>;
  readonly tops: ReadonlySet<string>;
  readonly kinds: ReadonlyMap<string, KindRow>;
  readonly laneOf: (workspace: string, scope: string | null) => string | undefined;
  readonly today: string;
  readonly roots: Roots;
  /** The most rows read apart. */
  readonly most: number;
}

/** A plan, a goal, and a machine's card are no work, so a query finds one only when it names a kind. */
const workOnly = (q: ParsedQuery, roots: Roots): string => (q.clauses.some((c) => c.field === 'base' || c.field === 'kind' || c.field === 'key') ? '' : ` and ${rootsSql(roots)}`);

/** What a query finds in some spaces: the drawn rows it keeps, and the rest as rows of their own; else the words of what is wrong with it. */
export async function foundBy(ctx: AppContext, p: Principal, f: Find): Promise<Omit<OrchestrateWork['filter'], 'query'>> {
  try {
    const reach = await reachOf(ctx, p);
    const { find, parsed } = await compileQuery(ctx, p, reach, f.query);
    const { sort: _sort, limit: _limit, offset: _offset, countBy: _count, after: _after, ...q } = find;
    const { where, params } = await itemWhere(ctx, p, { workspaces: [...f.spaces], not: [{ not: [q] }] }, reach);
    const head = `from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where ${where.join(' and ')}${workOnly(parsed, f.roots)}`;
    const all = await ctx.dbRead.query<{ key: string }>(`select i.key ${head} order by i.updated_at desc, i.key`, params);
    const apart = all.filter((r) => !f.drawn.has(r.key)).map((r) => r.key);
    const extra = apart.length ? await apartRows(ctx, p, f, apart.slice(0, f.most)) : [];
    return { keys: all.filter((r) => f.drawn.has(r.key)).map((r) => r.key), ...(extra.length ? { extra } : {}), ...(apart.length > f.most ? { more: apart.length - f.most } : {}) };
  } catch (e) {
    return { keys: [], error: e instanceof Error ? e.message : 'That filter did not read.' };
  }
}

/** How much a saved view finds in some spaces, as its list counts it: nothing for one that no longer reads. */
export async function countOf(ctx: AppContext, p: Principal, spaces: readonly string[], query: string, roots: Roots = 'work'): Promise<number | undefined> {
  try {
    const reach = await reachOf(ctx, p);
    const { find, parsed } = await compileQuery(ctx, p, reach, query);
    const { sort: _sort, limit: _limit, offset: _offset, countBy: _count, after: _after, ...q } = find;
    const { where, params } = await itemWhere(ctx, p, { workspaces: [...spaces], not: [{ not: [q] }] }, reach);
    const [r] = await ctx.dbRead.query<{ n: number }>(`select count(*)::int as n from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where ${where.join(' and ')}${workOnly(parsed, roots)}${leavesAside(parsed) ? ` and ${READINESS_SQL} <> 'aside'` : ''}`, params);
    return r?.n ?? 0;
  } catch {
    return undefined;
  }
}

/** Everything some spaces' lists hold, finished work too: how much there is, and each place in the product it names. */
export async function heldIn(ctx: AppContext, p: Principal, spaces: readonly string[], roots: Roots): Promise<{ readonly n: number; readonly named: readonly Readonly<Record<string, unknown>>[] }> {
  const reach = await reachOf(ctx, p);
  const { where, params } = await itemWhere(ctx, p, { workspaces: [...spaces] }, reach);
  const [r] = await ctx.dbRead.query<{ n: number; named: Readonly<Record<string, unknown>>[] | null }>(
    `select count(*)::int as n, jsonb_agg(distinct jsonb_strip_nulls(jsonb_build_object('feature', i.labels -> 'feature', 'domain', i.labels -> 'domain'))) filter (where i.labels ?| array['feature', 'domain']) as named
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where ${where.join(' and ')} and ${rootsSql(roots)}`,
    params,
  );
  return { n: r?.n ?? 0, named: r?.named ?? [] };
}

/** Rows for items the page draws nowhere else, in the order given. */
async function apartRows(ctx: AppContext, p: Principal, f: Find, keys: readonly string[]): Promise<WorkRow[]> {
  const gos = await startedOn(ctx, p, keys);
  const rows = await ctx.dbRead.query<{ key: string; title: string; short: string | null; state: string; class: string; labels: Record<string, unknown>; tags: string[]; ref: string | null; workspace: string; workspace_id: string; scope: string | null; kind_id: string; created_at: Date; updated_at: Date; ready: Readiness; plan: string | null; epic: string | null }>(
    `select i.key, i.title, i.labels ->> 'short' as short, i.state, i.class, i.labels, i.tags, i.ref, w.slug as workspace, i.workspace_id, coalesce(i.scope, w.scope) as scope, i.kind_id, i.created_at, i.updated_at, ${READINESS_SQL} as ready,
            (select x.key from items x where x.id = i.plan_id) as plan, (select x.key from items x where x.id = i.parent_id) as epic
       from items i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])`,
    [p.orgId, [...keys]],
  );
  const by = new Map(rows.map((r) => [r.key, r]));
  const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
  return keys.flatMap((key): WorkRow[] => {
    const r = by.get(key);
    if (!r) return [];
    const kind = f.kinds.get(r.kind_id);
    const lane = f.laneOf(r.workspace_id, r.scope);
    const [type, priority, size] = [text(r.labels['type']), text(r.labels['priority']), text(r.labels['size'])];
    const closed = r.class === 'done' || r.class === 'parked';
    const says = closed ? (kind?.definition.states.find((s) => s.id === r.state)?.text ?? r.state) : undefined;
    return [{
      key, title: r.title, ...(r.short ? { short: r.short } : {}), href: itemHref(r.workspace, key), ...(lane ? { lane } : {}), ...(kind ? { kind: kind.address } : {}), ...(r.epic ? { epic: r.epic } : {}),
      state: f.tops.has(key) && r.class === 'in-progress' ? 'building' : STATE[r.ready], ready: r.ready, ...(says ? { says } : {}), ...(gos.has(key) ? { go: startedText(gos.get(key)!) } : {}),
      ...(type ? { type } : {}), ...(priority ? { priority } : {}), ...(size ? { size } : {}), ...(r.tags.length ? { tags: r.tags } : {}), ...(r.ref ? { ref: r.ref } : {}), ...(r.plan ? { plan: r.plan } : {}),
      ...(kind && isRequest(kind.definition) ? { request: true as const } : {}),
      ...(kind && !builderTakes(rootOf(kind.definition)) ? { byHand: true as const } : {}),
      created: dayOf(new Date(r.created_at)), moved: dayOf(new Date(r.updated_at)), changed: Math.floor(new Date(r.updated_at).getTime() / 1000), ...(f.tops.has(key) ? { epicItself: true as const } : {}), ...(closed ? { closed: true as const } : {}),
    }];
  });
}
