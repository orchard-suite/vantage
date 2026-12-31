/**
 * Where a link written as the path of a page file leads (VAN-3110). A
 * folder of Markdown files links its pages by path (`projects/plan.md`,
 * `../plan.md`), and in a hub each page is a document of its own that its
 * person may sort anywhere inside its top folder, so only the hub knows
 * which document a path became. The page keeps its words. The path is
 * read against the page's own path, then from the top, by the journal
 * contract's rules (`journal/paths.ts`), in every space.
 *
 * A draw works out where each link leads as it draws. The link index keeps
 * where each led last, as a `link` whose `written_as` is `path:` and the
 * path, with no target while no page is there. When a page is filed,
 * renamed, moved, added, or taken away, the database queues one pass over
 * its space's links (`page-links`), and every document whose link leads
 * somewhere new draws again.
 */
import { MapAssetSource } from '@vantage/render';
import { pagePathOf, pagePathsFrom } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { homeOf, PAGES, pathOf, segmentOf, SLUG, topNamed } from '../journal/paths.ts';
import { pageLinks, type PageLink } from '../render/save-facts.ts';
import { enqueue, enqueueDraws } from '../worker/jobs.ts';
import { foldersOf, type FolderRow } from './folders.ts';
import { loadStored } from './model.ts';
import { readPage } from './pages.ts';
import { headVersion, type DocumentRow } from './repo.ts';

/** How the index writes a link to a page file, apart from every link that names a document. */
const WRITTEN = 'path:';
/** The index's rows of links to page files, told by the words its partial index holds. */
const PATHS = "l.rel = 'link' and l.written_as like 'path:%'";

/** Whether an index row is a link to a page file, whose words follow no move. */
export const isPageLink = (writtenAs: string): boolean => writtenAs.startsWith(WRITTEN);
/** The path such a row was written as. */
export const pathWritten = (writtenAs: string): string => writtenAs.slice(WRITTEN.length);

/** A link to a page file, by the document that holds it and the page's own file there. */
interface From {
  readonly source: string;
  readonly file: string;
  readonly path: string;
}

/** The page a link leads to. */
interface Target {
  readonly id: string;
  readonly slug: string;
  readonly view: string;
}

/** Each folder's top folder, by the folder's id. */
function topsOf(folders: readonly FolderRow[]): Map<string, FolderRow> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out = new Map<string, FolderRow>();
  for (const f of folders) {
    let at = f;
    for (let n = 0; at.parent_id !== null && n < 64; n++) at = byId.get(at.parent_id) ?? { ...at, parent_id: null };
    out.set(f.id, at);
  }
  return out;
}

/** The page each link leads to in its space, or undefined where none is; three statements, however many links. */
async function resolve(db: Db, workspaceId: string, links: readonly From[]): Promise<(Target | undefined)[]> {
  if (!links.length) return [];
  const folders = await foldersOf(db, workspaceId);
  const tops = topsOf(folders);
  const sources = new Map(
    (
      await db.query<{ id: string; slug: string; folder_id: string | null; pages: number }>(
        "select d.id, d.slug, d.folder_id, (select count(*)::int from things t where t.home_id = d.id and t.kind = 'view' and t.path is not null and t.deleted_at is null) as pages from documents d where d.id = any($1::text[])",
        [[...new Set(links.map((l) => l.source))]],
      )
    ).map((d) => [d.id, d]),
  );
  const homes = links.map(({ source, file, path }) => {
    const doc = sources.get(source);
    if (!doc) return [];
    const top = doc.folder_id === null ? undefined : tops.get(doc.folder_id);
    // A page of its own answers to its top folder; a document that still holds many answers to its own slug.
    const names = top === undefined ? [doc.slug] : doc.pages > 1 ? [doc.slug, segmentOf(top)] : [segmentOf(top), doc.slug];
    const starts = names.map((name) => pathOf(name, file) ?? '');
    return [...new Set(starts.flatMap((at) => pagePathsFrom(at, path)))].map(homeOf).filter((h) => SLUG.test(h.document));
  });
  const files = [...new Set(homes.flat().map((h) => h.page))];
  if (!files.length) return links.map(() => undefined);
  const pages = await db.query<Target & { folder_id: string | null; path: string }>(
    `select d.id, d.slug, d.folder_id, t.name as view, t.path from things t join documents d on d.id = t.home_id
       where t.workspace_id = $1 and d.workspace_id = $1 and t.kind = 'view' and t.deleted_at is null and t.path = any($2::text[]) order by d.created_at, d.id, t.name`,
    [workspaceId, files],
  );
  const byFile = new Map<string, typeof pages>();
  for (const p of pages) (byFile.get(p.path) ?? byFile.set(p.path, []).get(p.path)!).push(p);
  return homes.map((tried) => {
    for (const home of tried) {
      const held = byFile.get(home.page) ?? [];
      const top = topNamed(folders, home.document)?.id;
      const hit = held.find((p) => p.slug === home.document) ?? (top === undefined ? undefined : held.find((p) => p.folder_id !== null && tops.get(p.folder_id)?.id === top));
      if (hit) return { id: hit.id, slug: hit.slug, view: hit.view };
    }
    return undefined;
  });
}

/** The address of a Markdown link, bare or in angle brackets, or of a reference's definition. */
const ADDRESS = /(?:\]\(\s*|^ {0,3}\[[^\]\n]+\]:\s*)(?:<([^<>\n]*)>|((?:[^\s()<>]|\([^\s()<>]*\))+))/gm;

/** Every path of a page file a text may link: more than it draws is safe, since a draw asks only for those it meets. */
function pathsIn(text: string): string[] {
  const out = new Set<string>();
  if (!/\.md/i.test(text)) return [];
  for (const m of text.matchAll(ADDRESS)) {
    const at = pagePathOf((m[1] ?? m[2]!).replace(/\\([!-/:-@[-`{-~])/g, '$1'));
    if (at) out.add(at.path);
  }
  return [...out];
}

/** Where each link leads, by the page's own file (empty for a page written in the YAML) and its path; null where no page is. */
export type PagePaths = Readonly<Record<string, Readonly<Record<string, { readonly document: string; readonly view: string } | null>>>>;

/** Where the links to page files in a version's text lead, for a draw or a check of a document the space holds; undefined when it links none. */
export async function pagePathsFor(db: Db, scope: { workspaceId: string; self: string; yaml: string; files: Readonly<Record<string, Uint8Array>> }): Promise<PagePaths | undefined> {
  const links = [
    ...pathsIn(scope.yaml).map((path) => ({ file: '', path })),
    ...Object.entries(scope.files).flatMap(([file, bytes]) => (/\.md$/i.test(file) ? pathsIn(new TextDecoder().decode(bytes)).map((path) => ({ file, path })) : [])),
  ];
  if (!links.length) return undefined;
  const source = (await db.query<{ id: string }>('select id from documents where workspace_id = $1 and slug = $2', [scope.workspaceId, scope.self]))[0]?.id;
  if (source === undefined) return undefined;
  const found = await resolve(db, scope.workspaceId, links.map((l) => ({ source, ...l })));
  const out: Record<string, Record<string, { document: string; view: string } | null>> = {};
  links.forEach((l, i) => ((out[l.file] ??= {})[l.path] = found[i] ? { document: found[i].slug, view: found[i].view } : null));
  return out;
}

/** The slugs of the documents a version's links to page files lead to. */
export const linkedByPath = (paths: PagePaths | undefined): string[] => [...new Set(Object.values(paths ?? {}).flatMap((p) => Object.values(p).flatMap((to) => (to ? [to.document] : []))))];

/** Keeps the links to page files a document's head writes, for a document whose earlier ones are gone, and answers those that lead to no page. One that leads nowhere queues a pass: its page may be on its way in another save. */
export async function indexPageLinks(tx: Db, doc: { readonly id: string; readonly orgId: string; readonly workspaceId: string }, links: readonly PageLink[]): Promise<PageLink[]> {
  const found = await resolve(tx, doc.workspaceId, links.map((l) => ({ source: doc.id, file: l.file, path: l.path })));
  const rows = links.flatMap((l, i) => (found[i]?.id === doc.id ? [] : [{ view: l.view, target: found[i]?.id ?? null, ref: found[i]?.view ?? l.path, written: WRITTEN + l.path }]));
  if (!rows.length) return [];
  await tx.query(
    `insert into links (org_id, source_kind, source_id, version_id, place_kind, place_id, rel, target_id, target_ref, written_as)
       select $1, 'document', $2, (select head_version_id from documents where id = $2), 'view', r.view, 'link', r.target, r.ref, r.written from jsonb_to_recordset($3::jsonb) as r(target text, view text, ref text, written text)`,
    [doc.orgId, doc.id, JSON.stringify(rows)],
  );
  const missing = links.filter((_, i) => !found[i]);
  if (missing.length) await enqueue(tx, { orgId: doc.orgId, kind: 'page-links', payload: { workspace: doc.workspaceId }, dedupeKey: `page-links:${doc.workspaceId}` });
  return missing;
}

/** One link to a page file as the index holds it. */
interface Held extends From {
  readonly place_id: string;
  readonly written_as: string;
  readonly target_id: string | null;
  readonly target_ref: string;
}

const held = (db: Db, where: string, id: string | readonly string[]): Promise<Held[]> =>
  db.query<Held>(
    `select l.source_id as source, l.place_id, l.written_as, l.target_id, l.target_ref, coalesce(t.path, '') as file, substr(l.written_as, ${WRITTEN.length + 1}) as path
       from links l join documents d on d.id = l.source_id left join things t on t.home_id = l.source_id and t.kind = 'view' and t.name = l.place_id and t.deleted_at is null
      where ${PATHS} and ${where} order by l.source_id, l.place_id, l.written_as`,
    [id],
  );

/** The links of these documents that lead to no page as their space stands now. */
export async function missingPages(db: Db, workspaceId: string, documentIds: readonly string[]): Promise<(Pick<PageLink, 'file' | 'path'> & { readonly source: string })[]> {
  const rows = await held(db, 'l.source_id = any($1::text[])', documentIds);
  const found = await resolve(db, workspaceId, rows);
  return rows.flatMap((r, i) => (found[i] ? [] : [{ source: r.source, file: r.file, path: r.path }]));
}

/** The missing pages of one page as words a writer reads. */
export function describeMissing(page: string, paths: readonly string[]): string {
  const more = paths.length > 12 ? ` and ${paths.length - 12} more` : '';
  return `${page} links to ${paths.slice(0, 12).join(', ')}${more}, and no page is there. Write the page at that path, and the link opens it; or fix the path`;
}

/** Works out again where every link to a page file in a space leads, and draws each document whose link leads somewhere new. */
async function settle(ctx: AppContext, orgId: string, workspaceId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const rows = await held(tx, 'd.workspace_id = $1', workspaceId);
    const found = await resolve(tx, workspaceId, rows);
    const moved = rows.flatMap((r, i) => {
      const now = { target: found[i]?.id ?? null, ref: found[i]?.view ?? r.path };
      return now.target === r.target_id && now.ref === r.target_ref ? [] : [{ source: r.source, view: r.place_id, written: r.written_as, ...now }];
    });
    if (!moved.length) return;
    await tx.query(
      `update links l set target_id = r.target, target_ref = r.ref from jsonb_to_recordset($1::jsonb) as r(source text, view text, written text, target text, ref text)
        where l.source_id = r.source and l.place_id = r.view and l.rel = 'link' and l.written_as = r.written`,
      [JSON.stringify(moved)],
    );
    await enqueueDraws(tx, { orgId, kind: 'overlay', documentIds: [...new Set(moved.map((m) => m.source))], payload: { reason: 'a page it links moved' } });
    ctx.log.info('page-links.settled', { workspaceId, links: rows.length, moved: moved.length });
  });
}

/** Documents one batch reads of those saved before the hub followed links to page files. */
const BATCH = 40;

/** Reads the links of one batch of documents saved before the hub kept them, and queues the next. */
async function readHeld(ctx: AppContext, orgId: string, after: string): Promise<void> {
  const docs = await ctx.db.query<DocumentRow>('select * from documents where org_id = $1 and id > $2 order by id limit $3', [orgId, after, BATCH]);
  for (const doc of docs) {
    const head = await headVersion(ctx.db, doc);
    if (!head) continue;
    const pages = await Promise.all(head.attachments.filter((a) => /\.md$/i.test(a.path)).map(async (a) => [a.path, (await readPage(ctx, head, a.path)) ?? ''] as const));
    if (![head.yaml, ...pages.map(([, text]) => text)].some((text) => pathsIn(text).length)) continue;
    const model = loadStored(head.yaml, head.imports).model;
    const links = model ? pageLinks(model, new MapAssetSource(Object.fromEntries(pages.map(([path, text]) => [path, new TextEncoder().encode(text)])))) : [];
    await ctx.db.transaction(async (tx) => {
      // A save since keeps its own.
      const now = (await tx.query<DocumentRow>('select * from documents where id = $1 for update', [doc.id]))[0];
      if (now?.head_version_id !== head.id) return;
      await tx.query(`delete from links l where l.source_id = $1 and ${PATHS}`, [doc.id]);
      await indexPageLinks(tx, { id: doc.id, orgId, workspaceId: now.workspace_id }, links);
    });
  }
  if (docs.length === BATCH) await enqueue(ctx.db, { orgId, kind: 'page-links', payload: { after: docs.at(-1)!.id } });
}

/** The `page-links` job: a space whose pages moved, or one batch of the links saved before the hub kept them. */
export function runPageLinks(ctx: AppContext, orgId: string, payload: Readonly<Record<string, unknown>>): Promise<void> {
  return payload['workspace'] !== undefined ? settle(ctx, orgId, String(payload['workspace'])) : readHeld(ctx, orgId, String(payload['after'] ?? ''));
}
