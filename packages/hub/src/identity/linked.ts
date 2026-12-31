/**
 * What links to a thing (VAN-3045), from the one link index: a document's
 * boxes and pages, a record's prose and Related, an item's links and body,
 * a journal's passages, a record's governs links. A link to a part of a
 * document (a box, a view, a heading) is kept by the document's id and the
 * part's name, so a part is found by its document and its name there. The
 * reader sees the sources they may open, and a count of the rest.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { ownWorkspaces, readsEstate } from '../authz.ts';
import { listed, openSources, type LinkRow, type NamedIn, type OpenSource, type OpenSources } from './open-sources.ts';
import { thingsById, type Thing } from './things.ts';

export interface LinkSource {
  /** The thing that links, at the address it has now. */
  readonly address: string;
  readonly kind: string;
  readonly id: string;
  readonly title: string;
  readonly url: string;
  /** Where in it, and how: `box orders-api cites`, `body names`, `item part-of`. */
  readonly places: readonly string[];
}

export interface LinkedFrom {
  readonly sources: readonly LinkSource[];
  /** Sources that are there and not among them: past the limit, or in workspaces the reader cannot open. */
  readonly more: number;
  readonly hidden: number;
}

/** The most links one thing's list is made from. */
const ROWS_MAX = 5_000;
const ROW = 'source_kind, source_id, place_kind, place_id, rel, written_as';
/** A web address names this hub's page only when it is this hub's address: another hub may hold the same path. `$base` is a parameter. */
const HERE = (base: string): string => `(rel not in ('page', 'names', 'person') or written_as not like 'http%' or starts_with(lower(written_as), lower(${base})))`;
const BY = 'order by source_kind, source_id, place_kind, place_id';
const baseOf = (ctx: AppContext): string => `${ctx.config.PUBLIC_URL}/`;

/** Parts of one document, by the names a link into it gives them. */
export interface PartRefs {
  readonly doc: string;
  readonly refs: readonly string[];
  /** The views it is shown by, and its own id: an embed holds the id of the view, the page's file, or the heading it shows (VAN-3047). */
  readonly views?: readonly string[];
  readonly id?: string;
}

/** The embeds of parts of a document: its views, the files they show, the headings and slides in both, and one part by its id. Each name is a parameter. */
const EMBEDS = (doc: string, views: string, id: string): string => `(rel = 'embed' and target_id = any(array(
  with own as (select id from things where home_id = ${doc} and deleted_at is null and ((kind = 'view' and name = any(${views}::text[]))
    or (kind = 'page' and name in (select path from things where home_id = ${doc} and kind = 'view' and deleted_at is null and name = any(${views}::text[])))))
  select id from own union select id from things where kind = 'section' and home_id in (select id from own) union select ${id}::text)))`;

/** The names a link into a document gives a part of it: a box or view by its id, a heading as view#heading. */
async function partRefs(ctx: Pick<AppContext, 'db'>, t: Thing): Promise<PartRefs | undefined> {
  if (t.kind === 'box' || t.kind === 'claim') return { doc: t.home_id, refs: [t.name] };
  if (t.kind === 'view') return { doc: t.home_id, refs: [t.name], views: [t.name], id: t.id };
  if (t.kind === 'page') {
    const views = await ctx.db.query<{ name: string }>("select name from things where home_id = $1 and kind = 'view' and path = $2 and deleted_at is null", [t.home_id, t.name]);
    const names = views.map((v) => v.name);
    return { doc: t.home_id, refs: names, views: names, id: t.id };
  }
  if (t.kind === 'section') {
    const [home] = await thingsById(ctx.db, t.org_id, [t.home_id]);
    if (!home) return undefined;
    const views = home.kind === 'view' ? [home.name] : (await ctx.db.query<{ name: string }>("select name from things where home_id = $1 and kind = 'view' and path = $2 and deleted_at is null", [home.home_id, home.name])).map((v) => v.name);
    return { doc: home.home_id, refs: views.map((v) => `${v}#${t.name}`), id: t.id };
  }
  return undefined;
}

/** Every link to a thing. A page's list holds the other pages of its own document; a whole document's holds other things alone. */
async function rowsTo(ctx: AppContext, thing: Thing): Promise<LinkRow[]> {
  const part = await partRefs(ctx, thing);
  if (part) return rowsToPart(ctx, part);
  // Whoever embeds a view of a document shows a part of it.
  const shown = thing.kind === 'document' ? " or (rel = 'embed' and target_id = any(array(select id from things where home_id = $1 union select id from things where kind = 'section' and home_id in (select id from things where home_id = $1))))" : '';
  return ctx.db.query<LinkRow>(`select ${ROW} from link_index where (target_id = $1${shown}) and source_id <> $1 and ${HERE('$2')} ${BY} limit ${ROWS_MAX}`, [thing.id, baseOf(ctx)]);
}

const rowsToPart = (ctx: AppContext, part: PartRefs): Promise<LinkRow[]> =>
  ctx.db.query<LinkRow>(
    `select ${ROW} from link_index where ((target_id = $1 and rel <> 'embed' and (target_ref = any($2::text[]) or split_part(target_ref, '/', 1) = any($2::text[]) or split_part(target_ref, '/', 2) = any($2::text[]))) or ${EMBEDS('$1', '$4', '$5')})
       and (source_id <> $1 or (rel in ('page', 'embed') and place_id <> all($2::text[]))) and ${HERE('$3')} ${BY} limit ${ROWS_MAX}`,
    [part.doc, part.refs, baseOf(ctx), part.views ?? [], part.id ?? null],
  );

/** What links from elsewhere to parts of one document, by the names a link gives them. */
export async function linkedToPart(ctx: AppContext, p: Principal, part: PartRefs): Promise<LinkedFrom> {
  return byThing(await openSources(ctx, p, (await rowsToPart(ctx, part)).filter((r) => r.source_id !== part.doc)), ROWS_MAX);
}

/** How a link reads in a line an agent reads; every other rel is its own word. */
const SAID: Readonly<Record<string, string>> = { page: 'links', embed: 'embeds', person: 'names', term: 'names', word: 'names' };

const placeOf = (r: LinkRow): string => {
  const rel = SAID[r.rel] ?? r.rel;
  return r.place_kind === r.place_id || r.place_id === '' ? `${r.place_kind} ${rel}` : `${r.place_kind} ${r.place_id} ${rel}`;
};

/** The sources as agents read them, one for each thing that links, its places together. */
export function byThing(open: OpenSources, limit: number): LinkedFrom {
  const by = new Map<string, LinkSource & { readonly places: string[] }>();
  for (const s of open.sources) {
    const had = by.get(s.id);
    const places = s.rows.map(placeOf);
    if (had) had.places.push(...places);
    else by.set(s.id, { address: s.address, kind: s.kind === 'page' || s.kind === 'diagram' ? 'document' : s.kind, id: s.id, title: s.kind === 'page' ? (s.part ?? s.title) : s.title, url: s.url, places });
  }
  const all = [...by.values()].map((s) => ({ ...s, places: [...new Set(s.places)].sort() })).sort((a, b) => a.address.localeCompare(b.address));
  return { sources: all.slice(0, limit), more: Math.max(0, all.length - limit), hidden: open.hidden };
}

export async function linkedFrom(ctx: AppContext, p: Principal, thing: Thing, limit = 50): Promise<LinkedFrom> {
  return byThing(await openSources(ctx, p, await rowsTo(ctx, thing)), limit);
}

/** What a page lists of what links to a thing or names it: the first of them, and how many more there are. */
export interface NamedList {
  readonly in: readonly NamedIn[];
  readonly more: number;
}

/** How many a list on a page shows. */
const LISTED = 50;

/** The list a person reads. It blends many spaces, so one who may open them all still reads the ones they work in, and the space they read it in (VAN-3132). */
export async function namedList(ctx: AppContext, p: Principal, sources: readonly OpenSource[], here?: string): Promise<NamedList> {
  const own = readsEstate(p) ? new Set((await ownWorkspaces(ctx.db, p)).map((w) => w.id)) : undefined;
  const mine = own ? sources.filter((s) => s.workspaceId === here || own.has(s.workspaceId)) : sources;
  return { in: mine.slice(0, LISTED).map(listed), more: Math.max(0, mine.length - LISTED) };
}

/**
 * What links to one page of a document: its other pages, pages elsewhere,
 * records, items, and journal passages. A link to the document with no
 * page named opens its first, so it is that page's: `opens` says this one is.
 */
export async function linkedToPage(ctx: AppContext, p: Principal, documentId: string, view: string, opens: boolean): Promise<readonly OpenSource[]> {
  const refs = [view, ...(opens ? [''] : [])];
  const rows = await ctx.db.query<LinkRow>(
    `select ${ROW} from link_index where ((target_id = $1 and rel <> 'embed' and (target_ref = any($2::text[]) or split_part(split_part(target_ref, '#', 1), '/', 1) = $3)) or ${EMBEDS('$1', 'array[$3::text]', 'null')}) and not (source_id = $1 and (rel not in ('page', 'embed') or place_id = $3)) and ${HERE('$4')} ${BY} limit ${ROWS_MAX}`,
    [documentId, refs, view, baseOf(ctx)],
  );
  return (await openSources(ctx, p, rows)).sources;
}

/** The pages, records, items, and journal passages whose words name an item, a record, or a person. An item's typed links are its relations and a record's citations are its Cited by, each listed on its own. */
export async function namedIn(ctx: AppContext, p: Principal, orgId: string, id: string): Promise<OpenSources> {
  const rows = await ctx.db.query<LinkRow>(
    `select ${ROW} from links l where org_id = $1 and target_id = $2 and source_id <> $2 and rel in ('names', 'embed', 'person') and ${HERE('$3')}
       and not exists (select 1 from links c where c.source_id = l.source_id and c.target_id = $2 and c.rel = 'cites') ${BY} limit ${ROWS_MAX}`,
    [orgId, id, baseOf(ctx)],
  );
  return openSources(ctx, p, rows);
}

/** A list as the lines an agent reads, each with its link. */
export const namedLines = (l: NamedList): string[] => [...l.in.map((n) => `[${n.title}](${n.url})${n.part ? `, ${n.part}` : ''}, ${n.space}`), ...(l.more ? [`${l.more} more`] : [])];

/** What links to a thing, as the lines an outline ends with. */
export function linkedLines(l: LinkedFrom, said = 'linked from'): string[] {
  const total = l.sources.length + l.more + l.hidden;
  if (!total) return [`${said}: nothing`];
  return [`${said}: ${total} thing${total === 1 ? '' : 's'}${l.more ? ` (the first ${l.sources.length})` : ''}${l.hidden ? ` (${l.hidden} where you cannot open)` : ''}`, ...l.sources.map((s) => `  ${s.address}${s.kind === 'item' || s.kind === 'record' ? '' : ` (${s.title})`}: ${s.places.join(', ')}`)];
}
