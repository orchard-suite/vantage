/**
 * The levels of a roadmap (VAN-3051). Work is one tree through part-of,
 * whatever kinds it crosses, and a roadmap stands somewhere on it: the
 * items it draws, the parents above them, and the kinds below. This reads
 * what the level bar shows for one reader, and narrows a roadmap to one
 * kind among its items and everything below them, with the parents that
 * hold those items so they still draw in lanes.
 */
import type { LevelItem, RoadmapLevels } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, notFound } from '../http.ts';
import { findItem, reachOf, visibleWhere, type Reach } from './access.ts';
import { kindNamed, type KindRow } from './kinds.ts';
import { neighboursOf, shown } from './neighbours.ts';
import { compileQuery } from './query-compile.ts';
import { itemWhere, type FindQuery } from './where.ts';

/** A condition on items joined to their kinds, with its parameters: what every roadmap read narrows by. */
export interface Narrow {
  readonly where: readonly string[];
  readonly params: unknown[];
}

/** The most items one menu of the bar offers. */
const LISTED = 50;
const LISTED_ROW = 'i.key, i.title, (select w.slug from workspaces w where w.id = i.workspace_id) as workspace';
/** Open ones first, in the order people put them. */
const LISTED_ORDER = `(i.class in ('done', 'parked')), i.rank nulls last, i.key`;
/** An item opens to a level of its own when the reader may see a part of it; `seen` says what they may see. */
const opensSql = (seen: string): string => `i.id in (select i.parent_id from items i where i.parent_id is not null and ${seen})`;

const drawnSql = (n: Narrow): string => `select i.id from items i join item_kinds k on k.id = i.kind_id where ${n.where.join(' and ')}`;
/** `t`: the items a roadmap draws and every item below them, at any depth. */
const treeSql = (n: Narrow): string => `t(id) as (${drawnSql(n)} union select c.id from items c join t on c.parent_id = t.id)`;

/** Narrows a roadmap to one kind: its items among those drawn and all below them, and each one's parent there. */
export async function levelWhere(ctx: AppContext, p: Principal, reach: Reach, drawn: Narrow, level: string): Promise<Narrow> {
  const kind = await kindNamed(ctx.dbRead, p.orgId, level);
  if (!kind) throw badRequest(`level names a kind of item by its address, and ${level} is none you may read`);
  const params = [...drawn.params, kind.id];
  const at = params.length;
  const vis = visibleWhere(reach, at + 1);
  params.push(...vis.params);
  return {
    where: ['i.org_id = $1', `i.id in (with recursive ${treeSql(drawn)}, held(id, parent_id) as (select x.id, x.parent_id from items x join t on t.id = x.id where x.kind_id = $${at}) select id from held union select held.parent_id from held join t on t.id = held.parent_id)`, vis.sql],
    params,
  };
}

/** Kinds from the top of the tree down: a kind comes after every kind that takes it as a part. */
function topDown(kinds: readonly KindRow[]): KindRow[] {
  const depths = new Map<string, number>();
  const depth = (k: KindRow, path: ReadonlySet<string>): number => {
    const known = depths.get(k.id);
    if (known !== undefined) return known;
    const on = new Set(path).add(k.id);
    const above = kinds.filter((o) => !on.has(o.id) && (o.definition.partIds ?? []).includes(k.id));
    const d = above.length ? 1 + Math.max(...above.map((o) => depth(o, on))) : 0;
    // A depth worked out inside a loop of kinds depends on where it was entered, so only the whole walk's is kept.
    if (!path.size) depths.set(k.id, d);
    return d;
  };
  return [...kinds].sort((a, b) => depth(a, new Set()) - depth(b, new Set()) || a.name.localeCompare(b.name));
}

type Listed = { readonly key: string; readonly title: string; readonly workspace: string };

/** An item's own level: the roadmap of it and everything below it. */
const levelHref = (x: Listed): string => `/w/${encodeURIComponent(x.workspace)}/work/${encodeURIComponent(x.key)}/parts`;
const listed = (x: Listed): LevelItem => ({ key: x.key, title: x.title, href: levelHref(x) });

/**
 * The levels around a kind's roadmap, a query's, or both together: the item
 * it stands on when the query names one with `under:`, the parents above,
 * the kinds of the items it draws and all below them, and the items one
 * step down that have parts of their own.
 */
export async function roadmapLevels(ctx: AppContext, p: Principal, of: { readonly kind?: string | undefined; readonly query?: string | undefined }): Promise<RoadmapLevels> {
  const reach = await reachOf(ctx, p);
  const kind = of.kind ? await kindNamed(ctx.dbRead, p.orgId, of.kind) : undefined;
  if (of.kind && !kind) throw notFound(`kind ${of.kind}`);
  const asked = of.query ? (await compileQuery(ctx, p, reach, of.query)).find : undefined;
  const find: FindQuery = kind ? { kinds: [kind.address], ...(asked ? { not: [{ not: [asked] }] } : {}) } : (asked ?? {});
  const here = asked?.under ? await findItem(ctx, p, asked.under, reach) : undefined;
  const drawn = await itemWhere(ctx, p, find, reach);
  const vis = visibleWhere(reach, drawn.params.length + 1);
  const params = [...drawn.params, ...vis.params];
  const [below, into, above] = await Promise.all([
    ctx.dbRead.query<KindRow>(`select * from item_kinds where id in (with recursive ${treeSql(drawn)} select distinct i.kind_id from items i join t on t.id = i.id where ${vis.sql}${here ? ` and i.id <> $${params.length + 1}::text` : ''})`, here ? [...params, here.item.id] : params),
    here
      ? intoOf(ctx, p, here.item.id, reach)
      : ctx.dbRead.query<Listed>(`with s as materialized (${drawnSql(drawn)}) select ${LISTED_ROW} from items i join s on s.id = i.id where not exists (select 1 from s u where u.id = i.parent_id) and ${opensSql(vis.sql)} order by ${LISTED_ORDER} limit ${LISTED + 1}`, params),
    here
      ? aboveOf(ctx, p, here)
      : ctx.dbRead.query<Listed>(`with s as materialized (${drawnSql(drawn)}) select ${LISTED_ROW} from items i where i.org_id = $1 and i.id in (select c.parent_id from items c join s on s.id = c.id) and not exists (select 1 from s where s.id = i.id) and ${vis.sql} order by ${LISTED_ORDER} limit ${LISTED + 1}`, params),
  ]);
  const cut = above.length > LISTED || into.length > LISTED;
  return {
    ...(here ? { here: listed({ key: here.item.key, title: here.item.title, workspace: (await slugOf(ctx, here.item.workspaceId)) ?? '' }) } : {}),
    above: above.slice(0, LISTED).map(listed),
    below: topDown(below).map((k) => ({ kind: k.address, name: k.name })),
    into: into.slice(0, LISTED).map(listed),
    ...(cut ? { more: true as const } : {}),
  };
}

const slugOf = async (ctx: AppContext, id: string): Promise<string | undefined> => (await ctx.dbRead.query<{ slug: string }>('select slug from workspaces where id = $1', [id]))[0]?.slug;

/** An item's own parts that have parts. */
function intoOf(ctx: AppContext, p: Principal, id: string, reach: Reach): Promise<Listed[]> {
  const vis = visibleWhere(reach, 3);
  return ctx.dbRead.query<Listed>(`select ${LISTED_ROW} from items i where i.org_id = $1 and i.parent_id = $2 and ${vis.sql} and ${opensSql(vis.sql)} order by ${LISTED_ORDER} limit ${LISTED + 1}`, [p.orgId, id, ...vis.params]);
}

/** The parents above an item, top first, from the first one the reader may see without a gap. */
async function aboveOf(ctx: AppContext, p: Principal, f: Awaited<ReturnType<typeof findItem>>): Promise<Listed[]> {
  const chain: Listed[] = [];
  for (const n of (await neighboursOf(ctx, p, f.item)).above) {
    if (!shown(n)) break;
    chain.push(n);
  }
  return chain.reverse();
}
