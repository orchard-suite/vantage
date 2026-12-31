/**
 * A query's answer (VAN-3042): a page of the rows `find` gives, each with
 * the columns the query asked for, the total, and the query text that
 * reads the next page, until every match is read. A column that names
 * another item names only one the reader may see.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { dayOf } from '../day.ts';
import { forecastOf } from '../forecast/plan.ts';
import { holdOf, holdShort } from '../forecast/holds.ts';
import { reachOf, visibleWhere, type Reach } from './access.ts';
import { find, FIND_LIMIT, proofLine, type Row } from './read.ts';
import { ASKED_COUNT } from './asker-read.ts';
import { linkText } from './links.ts';
import { compileQuery } from './query-compile.ts';
import { queryText, type Column, type ParsedQuery } from './query.ts';
import { TOP_OF, type FindQuery } from './where.ts';
import type { LinkRel } from './state.ts';
import type { Count } from './counts.ts';

/** A query's page when it names none. */
export const QUERY_PAGE = 40;

export interface QueryAnswer {
  readonly query: string;
  readonly parsed: ParsedQuery;
  readonly rows: readonly (Row & { readonly columns?: Readonly<Record<string, string>> })[];
  readonly total: number;
  readonly page: number;
  readonly pages: number;
  /** The query that reads the next page, while one is left. */
  readonly next?: string;
  /** With a count by a field asked: how many match each value, the largest first. */
  readonly counts?: Readonly<Record<string, number>>;
  /** With counts by several fields asked: each field's count, all from one read. */
  readonly facets?: Readonly<Record<string, Count>>;
}


const ITEM_COLUMNS: Partial<Record<Column, LinkRel>> = { 'waits-on': 'waits-on', toward: 'toward', relates: 'relates', duplicates: 'duplicates', 'came-from': 'came-from' };

/** A ticket a link names, `ticket:<source id>:<KEY>`, as its connector and key. */
const TICKET = /^ticket:([^:]+):(.+)$/;

/** The columns asked for, by key, for the rows of one page. */
async function columnsOf(ctx: AppContext, p: Principal, reach: Reach, keys: readonly string[], columns: readonly Column[]): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>(keys.map((k) => [k, {}]));
  if (!keys.length || !columns.length) return out;
  const items = await ctx.dbRead.query<{ id: string; key: string; links: { rel: string; target: string }[]; parent: string | null; top: string | null; plan: string | null; scope: string | null; asker: string | null; ref: string | null; asked: number | null; created_at: Date; state_since: Date; parts_done: number; parts: number }>(
    `select i.id, i.key, coalesce((select jsonb_agg(jsonb_build_object('rel', l.rel, 'target', l.target)) from item_links l where l.item_id = i.id), '[]'::jsonb) as links,
            i.parent_id as parent, i.plan_id as plan, ${columns.includes('epic') ? TOP_OF : 'null::text'} as top, coalesce(i.scope, (select w.scope from workspaces w where w.id = i.workspace_id)) as scope,
            (select coalesce(u.email, u.display_name) from users u where u.id = i.asker_id) as asker, i.ref, ${columns.includes('asked') ? ASKED_COUNT : 'null::int'} as asked, i.created_at, i.state_since,
            (select count(*)::int from items c where c.parent_id = i.id and c.class = 'done') as parts_done, (select count(*)::int from items c where c.parent_id = i.id) as parts
       from items i where i.org_id = $1 and i.key = any($2::text[])`,
    [p.orgId, [...keys]],
  );
  // The other items a column names, kept to the ones this reader may see.
  const named = [...new Set(items.flatMap((i) => [...(i.parent ? [i.parent] : []), ...(i.top ? [i.top] : []), ...(i.plan ? [i.plan] : []), ...i.links.filter((l) => Object.values(ITEM_COLUMNS).includes(l.rel as LinkRel)).map((l) => l.target)]))];
  const vis = visibleWhere(reach, 3);
  const seen = named.length ? new Map((await ctx.dbRead.query<{ id: string; key: string }>(`select i.id, i.key from items i where i.org_id = $1 and i.id = any($2::text[]) and ${vis.sql}`, [p.orgId, named, ...vis.params])).map((r) => [r.id, r.key])) : new Map<string, string>();
  // A came-from that names a ticket on another tracker reads as its connector and key: work-hub#OPS-12.
  const sources = columns.includes('came-from') ? new Map((await ctx.dbRead.query<{ id: string; slug: string }>('select id, slug from sources where org_id = $1', [p.orgId])).map((r) => [r.id, r.slug])) : new Map<string, string>();
  const ticketText = (target: string): string | undefined => {
    const m = TICKET.exec(target);
    return m && sources.has(m[1]!) ? `${sources.get(m[1]!)}#${m[2]}` : undefined;
  };
  const fc = columns.includes('forecast') ? await forecastOf(ctx.db, p.orgId) : undefined;
  for (const i of items) {
    const c = out.get(i.key)!;
    for (const col of columns) {
      const rel = ITEM_COLUMNS[col];
      if (rel) c[col] = i.links.filter((l) => l.rel === rel).map((l) => seen.get(l.target) ?? (rel === 'came-from' ? ticketText(l.target) : undefined)).filter((k): k is string => !!k).join(', ') || 'none';
      else if (col === 'parent') c[col] = (i.parent && seen.get(i.parent)) || 'none';
      else if (col === 'epic') c[col] = (i.top && seen.get(i.top)) || 'none';
      else if (col === 'plan') c[col] = (i.plan && seen.get(i.plan)) || 'none';
      else if (col === 'parts') c[col] = i.parts ? `${i.parts_done}/${i.parts} done` : 'none';
      else if (col === 'decision') c[col] = (await Promise.all(i.links.filter((l) => l.rel === 'decision').map((l) => linkText(ctx, 'decision', l.target)))).join(', ') || 'none';
      else if (col === 'proof') c[col] = await proofLine(ctx.dbRead, { id: i.id, links: i.links.map((l) => ({ rel: l.rel as LinkRel, target: l.target })) });
      else if (col === 'scope') c[col] = i.scope ?? 'none';
      else if (col === 'asker') c[col] = i.asker ?? 'nobody';
      else if (col === 'asked') c[col] = i.asked ? String(i.asked) : 'none';
      else if (col === 'ref') c[col] = i.ref ?? 'none';
      else if (col === 'created') c[col] = dayOf(i.created_at);
      else if (col === 'moved') c[col] = dayOf(i.state_since);
      else if (col === 'forecast') {
        const f = fc?.items[i.id];
        c[col] = f ? [`50% by ${f.p50}, 85% by ${f.p85}`, ...(fc ? [holdShort(holdOf(fc, f))] : [])].filter(Boolean).join('; ') : 'none';
      }
    }
  }
  return out;
}

/**
 * Runs a query's text as this reader: a page of rows, the total, and the
 * next page's query. `within` narrows it further, as a surface that shows
 * one kind does; it is never widened.
 */
export async function runQuery(ctx: AppContext, p: Principal, text: string, opts: { within?: FindQuery; page?: number; limit?: number; /** Take in the requests the reader reads in public, each row marked so. */ publicly?: boolean } = {}): Promise<QueryAnswer> {
  const reach = await reachOf(ctx, p);
  const { parsed, find: q } = await compileQuery(ctx, p, reach, text);
  const limit = Math.min(opts.limit ?? parsed.limit ?? QUERY_PAGE, FIND_LIMIT);
  const page = opts.page ?? parsed.page ?? 1;
  const within: FindQuery = opts.within ? { ...opts.within, not: [...(opts.within.not ?? []), { not: [q] }] } : q;
  const r = await find(ctx, p, { ...within, ...(opts.publicly ? { publicly: true } : {}), ...(q.sort ? { sort: q.sort } : {}), limit, offset: (page - 1) * limit }, reach);
  const pages = Math.max(1, Math.ceil(r.total / limit));
  const want = parsed.columns;
  const extra = await columnsOf(ctx, p, reach, r.rows.filter((x) => !x.public).map((x) => x.key), want.filter((c) => c !== 'owner'));
  const rows = r.rows.map((x) => (want.length ? { ...x, columns: { ...(x.public && want.includes('created') ? { created: x.created } : {}), ...(x.public && want.includes('moved') ? { moved: x.updated } : {}), ...extra.get(x.key), ...(want.includes('owner') ? { owner: x.owner ?? 'none' } : {}) } } : x));
  return { query: queryText(parsed, { page }), parsed, rows, total: r.total, page, pages, ...(page < pages ? { next: queryText(parsed, { page: page + 1 }) } : {}), ...(r.counts ? { counts: r.counts } : {}), ...(r.facets ? { facets: r.facets } : {}) };
}

/** The columns asked for, by key, for rows a surface read itself: the same answer a query's own columns give. */
export async function columnsFor(ctx: AppContext, p: Principal, keys: readonly string[], columns: readonly Column[]): Promise<Map<string, Record<string, string>>> {
  return columnsOf(ctx, p, await reachOf(ctx, p), keys, columns);
}

/** Each item's forecast finish by key, the median and the 85th percentile days and how often such days held, for the items the forecast holds. */
export async function forecastsFor(ctx: AppContext, p: Principal, keys: readonly string[]): Promise<Map<string, { p50: string; p85: string; held?: string }>> {
  if (!keys.length) return new Map();
  const ids = await ctx.dbRead.query<{ id: string; key: string }>('select id, key from items where org_id = $1 and key = any($2::text[])', [p.orgId, [...keys]]);
  const fc = await forecastOf(ctx.db, p.orgId);
  return new Map(
    ids.flatMap((i) => {
      const f = fc.items[i.id];
      const held = holdShort(holdOf(fc, f));
      return f ? [[i.key, { p50: f.p50, p85: f.p85, ...(held ? { held } : {}) }] as const] : [];
    }),
  );
}
