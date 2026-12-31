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
import { accessView, documentShown } from '../access/narrowing.ts';
import { addressesOf, thingsById, type Thing } from './things.ts';

export interface LinkSource {
  /** The thing that links, at the address it has now. */
  readonly address: string;
  readonly kind: string;
  readonly id: string;
  /** Where in it, and how: `box orders-api cites`, `body cites`, `item part-of`. */
  readonly places: readonly string[];
  /** For a document: its name, and where the hub shows it, on the view that links when one does. */
  readonly document?: { readonly name: string; readonly slug: string; readonly workspace: string; readonly view?: string };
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

/** Parts of one document, by the names a link into it gives them. */
export interface PartRefs {
  readonly doc: string;
  readonly refs: readonly string[];
  /** The part's own id, by which a page that embeds it holds it. */
  readonly embedded?: string;
}

/** The names a link into a document gives a part of it: a box or view by its id, a heading as view#heading. */
async function partRefs(ctx: Pick<AppContext, 'db'>, t: Thing): Promise<PartRefs | undefined> {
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
  if (part) return linkedToPart(ctx, p, thing.org_id, { ...part, embedded: thing.id }, limit);
  return sourcesOf(ctx, p, thing.org_id, await ctx.db.query<Row>('select source_id, place_kind, place_id, rel from link_index where target_id = $1 and source_id <> $1 order by source_id, place_kind, place_id', [thing.id]), limit);
}

/** What links to parts of one document, by the names a link gives them. */
export async function linkedToPart(ctx: Pick<AppContext, 'db'>, p: Principal, orgId: string, part: PartRefs, limit = 50): Promise<LinkedFrom> {
  const rows = await ctx.db.query<Row>(
    "select source_id, place_kind, place_id, rel from link_index where ((target_id = $1 and (target_ref = any($2::text[]) or split_part(target_ref, '/', 1) = any($2::text[]) or split_part(target_ref, '/', 2) = any($2::text[]))) or (target_id = $3 and rel = 'embed')) and source_id <> $1 order by source_id, place_kind, place_id",
    [part.doc, part.refs, part.embedded ?? null],
  );
  return sourcesOf(ctx, p, orgId, rows, limit);
}

async function sourcesOf(ctx: Pick<AppContext, 'db'>, p: Principal, orgId: string, rows: readonly Row[], limit: number): Promise<LinkedFrom> {
  const bySource = new Map<string, Row[]>();
  for (const r of rows) (bySource.get(r.source_id) ?? bySource.set(r.source_id, []).get(r.source_id)!).push(r);
  const things = (await thingsById(ctx.db, orgId, [...bySource.keys()])).filter((t) => t.deleted_at === null);
  const open = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w.slug]));
  const reached = things.filter((t) => t.workspace_id !== null && open.has(t.workspace_id));
  const documents = reached.filter((t) => t.kind === 'document').map((t) => t.id);
  // A document restricted away from the reader is counted with the rest they cannot open (VAN-2012).
  const shown = new Map(
    documents.length
      ? (await ctx.db.query<{ id: string; name: string; slug: string }>(`select d.id, d.name, d.slug from documents d ${accessView('$2', '$3', '$4')} where d.id = any($1::text[]) and ${documentShown('d')}`, [documents, [...open.keys()], p.userId, p.teamIds])).map((d) => [d.id, d])
      : [],
  );
  const seen = reached.filter((t) => t.kind !== 'document' || shown.has(t.id));
  const at = await addressesOf(ctx.db, orgId, seen);
  const sources = seen
    .map((t): LinkSource => {
      const mine = bySource.get(t.id) ?? [];
      const d = shown.get(t.id);
      const view = mine.find((r) => r.place_kind === 'page')?.place_id;
      return {
        address: at.get(t.id) ?? `x/${t.id}`,
        kind: t.kind,
        id: t.id,
        places: [...new Set(mine.map((r) => (r.place_kind === r.place_id ? `${r.place_kind} ${r.rel}` : `${r.place_kind} ${r.place_id} ${r.rel}`)))].sort(),
        ...(d ? { document: { name: d.name, slug: d.slug, workspace: open.get(t.workspace_id!)!, ...(view !== undefined ? { view } : {}) } } : {}),
      };
    })
    .sort((a, b) => a.address.localeCompare(b.address))
    .slice(0, limit);
  return { sources, hidden: things.length - seen.length };
}

/** What links to a thing, as the lines an outline ends with. */
export function linkedLines(l: LinkedFrom): string[] {
  if (!l.sources.length && !l.hidden) return ['linked from: nothing'];
  return [`linked from: ${l.sources.length + l.hidden} thing${l.sources.length + l.hidden === 1 ? '' : 's'}${l.hidden ? ` (${l.hidden} where you cannot open)` : ''}`, ...l.sources.map((s) => `  ${s.address}: ${s.places.join(', ')}`)];
}
