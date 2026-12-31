/**
 * The graph under a claim, or over one, read from the index in two trips
 * (VAN-3221): its lines, whether what each rests on moved, and the parts
 * each page is made of. What a reader may open is for whoever shows it.
 */
import type { AppContext } from '../context.ts';
import { LINE, type Line } from './lines.ts';
import { lineKey, movedOf, type ReadLine, type Why } from './moved.ts';
import { MOVED } from './moved-sql.ts';
import type { Graph, GraphLine } from './shape.ts';

/** How many steps a chain is followed: deeper than any argument a person reads. */
const DEPTH = 12;
/** The most lines one read weighs; past it the answer says it is not whole. */
export const LINES_MAX = 5000;

/** A line that takes part in a read: what an approval pinned, and what a proposal gives for its changes, count while the item is open. */
const COUNTS = `(s.slot not in ('pin', 'proposal') or exists (select 1 from item_rows si where si.id = s.holder_id and si.class not in ('done', 'parked')))`;

/** Every claim that rests on one of these, however far up, these first. A web page is one by its address. */
export async function claimsOver(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<string[]> {
  const rows = await ctx.dbRead.query<{ id: string }>(
    `with recursive up(id, depth) as (
       select x, 0 from unnest($2::text[]) x
       union select s.claim, up.depth + 1 from up join supports s on s.source = up.id where s.org_id = $1 and up.depth < ${DEPTH} and s.slot <> 'passage' and ${COUNTS})
     select id from up group by id order by min(depth), id limit ${LINES_MAX}`,
    [orgId, [...ids]],
  );
  return rows.map((r) => r.id);
}

/** These things and the parts inside them: a page is its sections, a document all it holds. */
export async function withParts(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<string[]> {
  const rows = await ctx.dbRead.query<{ id: string }>(
    `with recursive inside(id) as (
       select x from unnest($2::text[]) x
       union select t.id from inside join things t on t.home_id = inside.id where t.org_id = $1 and t.deleted_at is null and t.kind in ('page', 'section', 'view', 'box', 'claim'))
     select id from inside`,
    [orgId, [...ids]],
  );
  return rows.map((r) => r.id);
}

/** Everything these claims rest on, down to where each chain ends. */
export async function graphUnder(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<Graph> {
  const rows = await ctx.dbRead.query<{ parent: string | null; id: string; home: string | null; line: (Line & { moved: boolean }) | null }>(
    `with recursive down(id, depth) as (
       select x, 0 from unnest($2::text[]) x
       union select n.id, down.depth + 1 from down cross join lateral (
         select s.source as id from supports s where s.org_id = $1 and s.claim = down.id and s.source_kind in ('record', 'item', 'thing') and s.source is not null and ${COUNTS}
         union all select t.id from things t where t.home_id = down.id and t.deleted_at is null and t.kind in ('page', 'section', 'view', 'box', 'claim')) n
        where down.depth < ${DEPTH}),
     found as (select distinct id from down),
     held as (select s.claim, to_jsonb(l) as line from found join supports s on s.claim = found.id and s.org_id = $1 and ${COUNTS} cross join lateral (select ${LINE}, ${MOVED} as moved) l order by s.claim, s.slot, s.place, s.n limit ${LINES_MAX + 1})
     select null as parent, claim as id, null as home, line from held
     union all select t.home_id, t.id, case when t.kind = 'section' then t.home_id end, null from found join things t on t.id = found.id where t.kind in ('page', 'section', 'view', 'box', 'claim')`,
    [orgId, [...ids]],
  );
  const read = rows.flatMap((r): ReadLine[] => (r.line ? [r.line] : []));
  const why = await movedOf(ctx, ctx.dbRead, orgId, read);
  const lines = new Map<string, GraphLine[]>();
  for (const l of read.slice(0, LINES_MAX)) {
    const w: Why | undefined = why.get(lineKey(l));
    (lines.get(l.claim) ?? lines.set(l.claim, []).get(l.claim)!).push(w ? { ...l, why: w } : l);
  }
  const parts = new Map<string, string[]>();
  const pageOf = new Map<string, string>();
  for (const r of rows) {
    if (r.line || !r.parent) continue;
    (parts.get(r.parent) ?? parts.set(r.parent, []).get(r.parent)!).push(r.id);
    if (r.home) pageOf.set(r.id, r.home);
  }
  return { lines, parts, pageOf, whole: read.length <= LINES_MAX };
}
