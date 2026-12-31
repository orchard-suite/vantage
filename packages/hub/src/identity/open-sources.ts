/**
 * The sources of links, as one reader may see them (VAN-3045): each page
 * of a document, record, item, and journal passage a link sits in, with
 * its title and where it opens. A source the reader may not open is
 * counted and never named, and one in a restricted space, or in somebody's
 * journal, is not counted either.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { hiddenIn } from '../access/narrowing.ts';
import { accessibleWorkspaces, ownWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { placedByIds, refOf } from '../decisions/repo.ts';
import { dayLink, keepsJournal } from '../journal/text.ts';
import { documentLink, itemLink, recordLink } from '../text/links.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { hiddenFrom } from './reach.ts';

/** One link as the index holds it: what it sits in, and where in that. */
export interface LinkRow {
  readonly source_kind: 'document' | 'record' | 'item' | 'day';
  readonly source_id: string;
  readonly place_kind: string;
  readonly place_id: string;
  readonly rel: string;
  readonly written_as: string;
}

/** A page, a diagram, a record, an item, or a journal passage that links to a thing or names it. */
export interface NamedIn {
  readonly kind: 'page' | 'diagram' | 'record' | 'item' | 'day';
  readonly title: string;
  /** What it is a part of, when that says more: a page's document, a passage's day. */
  readonly part?: string;
  /** The space it sits in. */
  readonly space: string;
  readonly url: string;
}

/** A source with the links that sit in it. */
export interface OpenSource extends NamedIn {
  readonly id: string;
  /** Where an agent reads it. */
  readonly address: string;
  readonly workspaceId: string;
  readonly rows: readonly LinkRow[];
}

export interface OpenSources {
  readonly sources: readonly OpenSource[];
  /** Things that link here in a place the reader cannot open. */
  readonly hidden: number;
}

const PAGES: ReadonlySet<string> = new Set(['page', 'view']);

/** The order a list shows them in: what was written to be read, then what was decided, then work, then the journal's newest day. */
const ORDER = { page: 0, diagram: 1, record: 2, item: 3, day: 4 } as const;

const grouped = <T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r]);
  return out;
};

export async function openSources(ctx: AppContext, p: Principal, rows: readonly LinkRow[]): Promise<OpenSources> {
  if (!rows.length) return { sources: [], hidden: 0 };
  const of = (kind: LinkRow['source_kind']): Map<string, LinkRow[]> => grouped(rows.filter((r) => r.source_kind === kind), (r) => r.source_id);
  const spaces = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w]));
  const found = await Promise.all([documentsIn(ctx, p, spaces, of('document')), recordsIn(ctx, p, spaces, of('record')), itemsIn(ctx, p, of('item')), daysIn(ctx, p, of('day'))]);
  const sources = found.flatMap((f) => f.sources).sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (a.kind === 'day' ? b.address.localeCompare(a.address) : a.title.localeCompare(b.title)) || a.address.localeCompare(b.address));
  return { sources, hidden: found.reduce((n, f) => n + f.hidden, 0) };
}

type Spaces = ReadonlyMap<string, AccessibleWorkspace>;

async function documentsIn(ctx: AppContext, p: Principal, spaces: Spaces, by: ReadonlyMap<string, readonly LinkRow[]>): Promise<OpenSources> {
  if (!by.size) return { sources: [], hidden: 0 };
  const ids = [...by.keys()];
  const [docs, views] = await Promise.all([
    ctx.db.query<{ id: string; slug: string; name: string; workspace_id: string; level: string | null }>('select d.id, d.slug, d.name, d.workspace_id, w.level from documents d join workspaces w on w.id = d.workspace_id where d.org_id = $1 and d.id = any($2::text[]) and w.disabled_at is null', [p.orgId, ids]),
    ctx.db.query<{ home_id: string; name: string; path: string | null; title: string | null }>("select home_id, name, path, title from things where home_id = any($1::text[]) and kind = 'view' and deleted_at is null", [ids]),
  ]);
  const viewOf = new Map(views.map((v) => [`${v.home_id}\0${v.name}`, v]));
  const cut = new Map(await Promise.all([...new Set(docs.map((d) => d.workspace_id))].filter((id) => spaces.has(id)).map(async (id) => [id, await hiddenIn(ctx.db, p, id)] as const)));
  const sources: OpenSource[] = [];
  let hidden = 0;
  for (const d of docs) {
    const ws = spaces.get(d.workspace_id);
    const h = cut.get(d.workspace_id);
    if (!ws || !h) {
      if (!hiddenFrom({ level: d.level } as Parameters<typeof hiddenFrom>[0])) hidden++;
      continue;
    }
    // What a restriction keeps from them is not said to be there at all (VAN-2012).
    if (h.documents.has(d.id)) continue;
    const base = { id: d.id, address: `${ws.slug}/${d.slug}`, workspaceId: ws.id, space: ws.name };
    const link = documentLink(ctx, ws.slug, d.slug);
    const mine = by.get(d.id)!;
    for (const [view, held] of grouped(mine.filter((r) => PAGES.has(r.place_kind)), (r) => r.place_id)) {
      const v = viewOf.get(`${d.id}\0${view}`);
      if (v?.path && (h.pages.get(d.id)?.has(v.path) || h.sections.get(d.id)?.has(v.path) || h.withheld.get(d.id)?.has(v.path))) continue;
      const title = v?.title ?? d.name;
      sources.push({ ...base, kind: 'page', title, ...(title === d.name ? {} : { part: d.name }), url: `${link}#${encodeURIComponent(view)}`, rows: held });
    }
    const drawn = mine.filter((r) => !PAGES.has(r.place_kind));
    if (drawn.length) sources.push({ ...base, kind: 'diagram', title: d.name, url: link, rows: drawn });
  }
  return { sources, hidden };
}

async function recordsIn(ctx: AppContext, p: Principal, spaces: Spaces, by: ReadonlyMap<string, readonly LinkRow[]>): Promise<OpenSources> {
  const placed = await placedByIds(ctx.db, p.orgId, [...by.keys()]);
  const shut = placed.filter((r) => !spaces.has(r.workspace_id)).map((r) => r.workspace_id);
  const restricted = shut.length ? new Set((await ctx.db.query<{ id: string }>("select id from workspaces where id = any($1::text[]) and level = 'restricted'", [shut])).map((w) => w.id)) : new Set<string>();
  return {
    sources: placed.flatMap((r): OpenSource[] => {
      const ws = spaces.get(r.workspace_id);
      return ws ? [{ id: r.id, address: refOf(r), workspaceId: ws.id, space: ws.name, kind: 'record', title: `${refOf(r)} ${r.title}`, url: recordLink(ctx, ws.slug, refOf(r)), rows: by.get(r.id)! }] : [];
    }),
    hidden: shut.filter((id) => !restricted.has(id)).length,
  };
}

async function itemsIn(ctx: AppContext, p: Principal, by: ReadonlyMap<string, readonly LinkRow[]>): Promise<OpenSources> {
  if (!by.size) return { sources: [], hidden: 0 };
  const seen = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.db.query<{ id: string; key: string; title: string; workspace_id: string; slug: string; space: string; level: string | null; seen: boolean }>(
    `select i.id, i.key, i.title, i.workspace_id, w.slug, w.name as space, w.level, (${seen.sql}) as seen from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = any($2::text[]) and w.disabled_at is null`,
    [p.orgId, [...by.keys()], ...seen.params],
  );
  return {
    sources: rows.filter((r) => r.seen).map((r) => ({ id: r.id, address: r.key, workspaceId: r.workspace_id, space: r.space, kind: 'item', title: `${r.key} ${r.title}`, url: itemLink(ctx, r.slug, r.key), rows: by.get(r.id)! })),
    hidden: rows.filter((r) => !r.seen && r.level !== 'restricted').length,
  };
}

/** A journal is read by whoever its own space lets in: a Platform admin's reach over the estate opens nobody's days here. */
async function daysIn(ctx: AppContext, p: Principal, by: ReadonlyMap<string, readonly LinkRow[]>): Promise<OpenSources> {
  if (!by.size) return { sources: [], hidden: 0 };
  const spaces = new Map((await ownWorkspaces(ctx.db, p)).filter(keepsJournal).map((w) => [w.id, w]));
  const sources: OpenSource[] = [];
  for (const [id, held] of by) {
    const slash = id.indexOf('/');
    const ws = spaces.get(id.slice(0, slash));
    if (!ws) continue;
    const day = id.slice(slash + 1);
    const at = { id, address: `${ws.slug}/journal/${day}`, workspaceId: ws.id, space: ws.name, kind: 'day' as const, url: dayLink(ctx, ws.slug, day) };
    for (const [passage, rows] of grouped(held, (r) => r.place_id)) sources.push({ ...at, title: passage || `Journal, ${day}`, ...(passage ? { part: `Journal, ${day}` } : {}), rows });
  }
  return { sources, hidden: 0 };
}

/** A source as a page lists it. */
export const listed = ({ kind, title, part, space, url }: NamedIn): NamedIn => ({ kind, title, ...(part ? { part } : {}), space, url });
