/**
 * What links to a thing (VAN-3045), from the one link index: a document's
 * boxes and pages, a record's prose and Related, an item's links, a
 * record's governs links. A link to a part of a document (a box, a view,
 * a heading) is kept by the document's id and the part's name, so a part
 * is found by its document and its name there. The reader sees the
 * sources they may open, and a count of the rest.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { addressesOf, thingsById, type Thing } from './things.ts';

export interface LinkSource {
  /** The thing that links, at the address it has now. */
  readonly address: string;
  readonly kind: string;
  readonly id: string;
  /** Where in it, and how: `box orders-api cites`, `body cites`, `item part-of`. */
  readonly places: readonly string[];
}

export interface LinkedFrom {
  readonly sources: readonly LinkSource[];
  /** Sources in workspaces the reader cannot open. */
  readonly hidden: number;
}

interface Row {
  readonly source_id: string;
  readonly place_kind: string;
  readonly place_id: string;
  readonly rel: string;
}

/** The names a link into a document gives a part of it: a box or view by its id, a heading as view#heading. */
async function partRefs(ctx: Pick<AppContext, 'db'>, t: Thing): Promise<{ doc: string; refs: string[] } | undefined> {
  if (t.kind === 'box' || t.kind === 'view') return { doc: t.home_id, refs: [t.name] };
  if (t.kind === 'page') {
    const views = await ctx.db.query<{ name: string }>("select name from things where home_id = $1 and kind = 'view' and path = $2 and deleted_at is null", [t.home_id, t.name]);
    return { doc: t.home_id, refs: views.map((v) => v.name) };
  }
  if (t.kind === 'section') {
    const [home] = await thingsById(ctx.db, t.org_id, [t.home_id]);
    if (!home) return undefined;
    const views = home.kind === 'view' ? [home.name] : (await ctx.db.query<{ name: string }>("select name from things where home_id = $1 and kind = 'view' and path = $2 and deleted_at is null", [home.home_id, home.name])).map((v) => v.name);
    return { doc: home.home_id, refs: views.map((v) => `${v}#${t.name}`) };
  }
  return undefined;
}

export async function linkedFrom(ctx: Pick<AppContext, 'db'>, p: Principal, thing: Thing, limit = 50): Promise<LinkedFrom> {
  const part = await partRefs(ctx, thing);
  const rows = part
    ? await ctx.db.query<Row>(
        "select source_id, place_kind, place_id, rel from link_index where ((target_id = $1 and (target_ref = any($2::text[]) or split_part(target_ref, '/', 1) = any($2::text[]) or split_part(target_ref, '/', 2) = any($2::text[]))) or (target_id = $3 and rel = 'embed')) and source_id <> $1 order by source_id, place_kind, place_id",
        [part.doc, part.refs, thing.id],
      )
    : await ctx.db.query<Row>('select source_id, place_kind, place_id, rel from link_index where target_id = $1 and source_id <> $1 order by source_id, place_kind, place_id', [thing.id]);
  const bySource = new Map<string, Set<string>>();
  for (const r of rows) bySource.set(r.source_id, (bySource.get(r.source_id) ?? new Set()).add(r.place_kind === r.place_id ? `${r.place_kind} ${r.rel}` : `${r.place_kind} ${r.place_id} ${r.rel}`));
  const things = await thingsById(ctx.db, thing.org_id, [...bySource.keys()]);
  const open = new Set((await accessibleWorkspaces(ctx.db, p)).map((w) => w.id));
  const seen = things.filter((t) => t.deleted_at === null && t.workspace_id !== null && open.has(t.workspace_id));
  const at = await addressesOf(ctx.db, thing.org_id, seen);
  const sources = seen
    .map((t): LinkSource => ({ address: at.get(t.id) ?? `x/${t.id}`, kind: t.kind, id: t.id, places: [...(bySource.get(t.id) ?? [])].sort() }))
    .sort((a, b) => a.address.localeCompare(b.address))
    .slice(0, limit);
  return { sources, hidden: things.filter((t) => t.deleted_at === null).length - seen.length };
}

/** What links to a thing, as the lines an outline ends with. */
export function linkedLines(l: LinkedFrom): string[] {
  if (!l.sources.length && !l.hidden) return ['linked from: nothing'];
  return [`linked from: ${l.sources.length + l.hidden} thing${l.sources.length + l.hidden === 1 ? '' : 's'}${l.hidden ? ` (${l.hidden} where you cannot open)` : ''}`, ...l.sources.map((s) => `  ${s.address}: ${s.places.join(', ')}`)];
}
