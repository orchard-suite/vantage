/**
 * The journal contract's pages in a personal workspace (JNL-3001,
 * VAN-3110): a page keeps the path the contract names it by, and it is a
 * document of its own. The first folder of its path names a top folder of
 * the workspace, by the folder's slug or the slug of its name, and the
 * page's file in its document is the rest of the path: `projects/x.md` is
 * the document in `projects` whose page is `pages/x.md`;
 * `career/goals/2027.md` is the one in `career` whose page is
 * `pages/goals/2027.md`. A page with no folder, and the `_system/` folder,
 * live in the folder `ops`. A page is found anywhere inside its top
 * folder, so a person may sort it into a folder there. A new page makes
 * its document, and the folders its path names. A pages document that
 * still holds many pages is read and written where it stands until the
 * hub's move gives each page its own document. docs/pages.md in the
 * journal plugin is the contract; the plugin's path rules hold here too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { badRequest } from '../http.ts';
import { slug as slugOf } from '@vantage/model';
import { whoOf } from '../decisions/write.ts';
import { folderAt, folderIn, foldersOf, type FolderRow } from '../documents/folders.ts';
import { readPage } from '../documents/pages.ts';
import { documentBySlug, documentsWithHeads, headVersion, type DocumentRow, type VersionRow } from '../documents/repo.ts';
import { documentMovedTo } from '../identity/resolve.ts';
import { pagePaths } from '../text/things.ts';
import { personalWorkspace } from '../text/workspace-at.ts';
import { write } from '../text/change.ts';
import { JOURNAL, journalRevision } from './store.ts';
import { OPS, isPagesDocument } from './ops.ts';
import { composed, listText, namedPageText, namedStaleText, namedWrittenText, writeArgs, type Edit } from './contract.ts';

/** The folder of `ops` that keeps its own name inside it. */
const SYSTEM = '_system';
/** Where a pages document keeps its pages. */
const PAGES = 'pages/';
/** A folder that names a pages document: a document's slug. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Where a contract path lives: the document and the page inside it. */
export interface PageHome {
  readonly document: string;
  readonly page: string;
}

/** A path in its plain form, refused with a reason when the contract says it is not a page (or, for a folder, holds none). */
export function plainPath(raw: string, arg: 'path' | 'dir'): string {
  const q = JSON.stringify;
  const rel = raw.trim();
  if (!rel) throw badRequest(`${arg} is required: name it relative to the ops folder, such as projects/alpha.md`);
  if (rel.includes('\\')) throw badRequest(`${arg} ${q(raw)} must use / between folders, not \\`);
  if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) throw badRequest(`${arg} ${q(raw)} must be relative to the ops folder, not absolute`);
  const parts = rel.split('/').filter((s) => s !== '' && s !== '.');
  if (parts.includes('..')) throw badRequest(`${arg} ${q(raw)} must not use ..: name it from the top of the ops folder`);
  const clean = parts.join('/') || '.';
  if (arg === 'path' && (clean === '.' || !/\.md$/i.test(clean))) throw badRequest(`path ${q(raw)} must end in .md: a page is a Markdown file`);
  const dot = parts.find((s) => s.startsWith('.'));
  if (dot) throw badRequest(`${q(clean)} is in a dot folder or is a dot file (${dot}); those are not pages`);
  const folders = arg === 'path' ? parts.slice(0, -1) : parts;
  if (folders[0]?.toLowerCase() === JOURNAL) throw badRequest(`${q(clean)} is in the journal folder (journal); read and write journal pages with read_journal and write_journal`);
  return clean;
}

/** The document and page a clean page path lives at. */
export function pageHome(clean: string): PageHome {
  const parts = clean.split('/');
  if (parts.length === 1 || parts[0]!.toLowerCase() === SYSTEM) return { document: OPS, page: PAGES + clean };
  const document = parts[0]!.toLowerCase();
  if (!SLUG.test(document)) throw badRequest(`"${clean}": its first folder (${parts[0]}) names a pages document, so it is lower case letters, digits, and dashes, at most 64`);
  if (document === OPS) throw badRequest(`"${clean}": the ops document holds the pages with no folder and _system/; write ${parts.slice(1).join('/')} instead`);
  return { document, page: PAGES + parts.slice(1).join('/') };
}

/** The contract path a document's page is listed at; undefined for a page no path reaches. */
export function pathOf(document: string, page: string): string | undefined {
  if (!page.startsWith(PAGES) || !/\.md$/i.test(page)) return undefined;
  const rest = page.slice(PAGES.length);
  if (document !== OPS) return `${document}/${rest}`;
  const parts = rest.split('/');
  return parts.length === 1 || parts[0]!.toLowerCase() === SYSTEM ? rest : undefined;
}

/** The first folder of a path that a top folder answers to: its slug, or the slug of its name. */
const segmentOf = (f: FolderRow): string => f.slug ?? slugOf(f.name);

/** A page where it lives now: its document, that document's head, and the page's file there. */
interface Placed {
  readonly doc: DocumentRow;
  readonly head: VersionRow;
  readonly page: string;
}

/** The document that holds a contract path's page: a pages document of many pages that still holds it, or the page's own document inside its top folder. */
async function placed(ctx: AppContext, ws: AccessibleWorkspace, home: PageHome): Promise<Placed | undefined> {
  const old = await documentBySlug(ctx.db, ws.id, home.document);
  const held = old ? await headVersion(ctx.db, old) : undefined;
  if (old && held && isPagesDocument(held.yaml) && pagePaths(held).includes(home.page)) return { doc: old, head: held, page: home.page };
  const top = (await foldersOf(ctx.db, ws.id)).filter((f) => f.parent_id === null && segmentOf(f) === home.document).sort((a, b) => Number(b.slug !== null) - Number(a.slug !== null))[0];
  if (!top) return undefined;
  const rows = await ctx.db.query<DocumentRow>(
    `with recursive tree(id) as (select $2::text union select f.id from folders f join tree on f.parent_id = tree.id)
     select d.* from documents d join versions v on v.id = d.head_version_id
       where d.workspace_id = $1 and d.folder_id in (select id from tree) and v.attachments @> $3::jsonb order by d.created_at, d.id limit 1`,
    [ws.id, top.id, JSON.stringify([{ path: home.page }])],
  );
  const head = rows[0] ? await headVersion(ctx.db, rows[0]) : undefined;
  return rows[0] && head && isPagesDocument(head.yaml) ? { doc: rows[0], head, page: home.page } : undefined;
}

/** A page's text as it stands, trimmed; empty when no document holds it. */
async function pageNow(ctx: AppContext, ws: AccessibleWorkspace, home: PageHome): Promise<{ text: string; version: string | undefined; at: Placed | undefined }> {
  const at = await placed(ctx, ws, home);
  if (!at) return { text: '', version: undefined, at: undefined };
  return { text: ((await readPage(ctx, at.head, at.page)) ?? '').trim(), version: at.head.id, at };
}

/**
 * The slug a new page's document gets, by one rule (VANW-911): its whole
 * path with `.md` dropped, each folder and the name joined by dashes, in
 * lower case (`projects/plan.md` is `projects-plan`, `follow-ups.md` is
 * `follow-ups`). When the workspace holds or held that slug, or a page of
 * the same write claimed it, the first free of `-2`, `-3`, and on.
 */
export function pageSlug(clean: string): string {
  return (slugOf(clean.replace(/\.md$/i, '').replace(/\//g, '-')) || 'page').slice(0, 60).replace(/-+$/, '');
}

async function freeSlug(ctx: AppContext, ws: AccessibleWorkspace, clean: string, claimed: ReadonlySet<string>): Promise<string> {
  const base = pageSlug(clean);
  const taken = async (s: string): Promise<boolean> => claimed.has(s) || Boolean((await documentBySlug(ctx.db, ws.id, s)) ?? (await documentMovedTo(ctx.db, ws.org_id, ws.id, s))) || (await ctx.db.query('select 1 as x from folders where workspace_id = $1 and slug = $2', [ws.id, s])).length > 0;
  if (!(await taken(base))) return base;
  for (let n = 2; ; n++) if (!(await taken(`${base}-${n}`))) return `${base}-${n}`;
}

/** Puts a new page's document in the folders its path names, made when there are none. */
async function file(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, home: PageHome, slug: string, surface: Surface): Promise<void> {
  const actor = { orgId: p.orgId, who: whoOf(p), surface };
  const dirs = home.page.slice(PAGES.length).split('/').slice(0, -1);
  await ctx.db.transaction(async (tx) => {
    const tops = (await foldersOf(tx, ws.id)).filter((f) => f.parent_id === null && segmentOf(f) === home.document).sort((a, b) => Number(b.slug !== null) - Number(a.slug !== null));
    const top = tops[0]?.id ?? (await folderIn(tx, ctx.log, actor, ws.id, null, home.document === OPS ? 'Ops' : home.document, home.document));
    await tx.query('update documents set folder_id = $3 where workspace_id = $1 and slug = $2', [ws.id, slug, await folderAt(tx, ctx.log, actor, ws.id, top, dirs)]);
  });
}

/** Whether a listed path sits under a folder: the whole workspace, or the folder and everything below it. */
const under = (path: string, dir: string): boolean => dir === '.' || path.toLowerCase().startsWith(`${dir.toLowerCase()}/`);

/** list_pages: every page of the caller's workspace, by its contract path, under a folder. */
export async function listPages(ctx: AppContext, p: Principal, dir: string | undefined): Promise<string> {
  const clean = dir?.trim() ? plainPath(dir, 'dir') : '.';
  const ws = await personalWorkspace(ctx, p, 'viewer');
  const folders = new Map((await foldersOf(ctx.db, ws.id)).map((f) => [f.id, f]));
  const topOf = (id: string | null): FolderRow | undefined => {
    let at = id === null ? undefined : folders.get(id);
    for (let n = 0; at && at.parent_id !== null && n < 64; n++) at = folders.get(at.parent_id);
    return at;
  };
  const sat = new Map((await ctx.db.query<{ id: string; folder_id: string | null }>('select id, folder_id from documents where workspace_id = $1', [ws.id])).map((r) => [r.id, r.folder_id]));
  const listed = new Map<string, string>();
  for (const { doc, head } of await documentsWithHeads(ctx.db, ws.id)) {
    if (!isPagesDocument(head.yaml)) continue;
    const pages = pagePaths(head);
    // A page of its own answers to its top folder; a document that still holds many answers to its own slug.
    const top = pages.length === 1 ? topOf(sat.get(doc.id) ?? null) : undefined;
    for (const page of pages) {
      const path = pathOf(top ? segmentOf(top) : doc.slug, page);
      if (path && under(path, clean) && !listed.has(path)) listed.set(path, journalRevision((await readPage(ctx, head, page)) ?? ''));
    }
  }
  return listText(clean, [...listed].map(([path, revision]) => ({ path, revision })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
}

/** read_page: one page by its contract path; a page not written yet reads as empty. */
export async function readContractPage(ctx: AppContext, p: Principal, path: string): Promise<string> {
  const clean = plainPath(path, 'path');
  const ws = await personalWorkspace(ctx, p, 'viewer');
  return namedPageText(clean, (await pageNow(ctx, ws, pageHome(clean))).text);
}

/** A refusal whose text is the whole answer the contract gives, page included. */
export class ContractRefusal extends Error {}

/** One page a write_page call writes. */
export interface PageWrite {
  readonly path: string;
  readonly revision?: string | undefined;
  readonly page?: string | undefined;
  readonly edits?: readonly Edit[] | undefined;
}

/** The most pages one write_page call writes. */
export const PAGES_AT_ONCE = 20;

/**
 * write_page: pages by their contract paths, each against the revision
 * its writer read; a new page makes its own document, in the folders its
 * path names. Many pages go in one write (VANW-911), so pages that
 * link each other are checked against each other as they will stand. Every
 * revision is checked before anything is written: one that moved writes
 * nothing. A page the save refuses is named, with the pages that did save.
 */
export async function writeContractPages(ctx: AppContext, p: Principal, reqs: readonly PageWrite[], surface: Surface): Promise<string> {
  if (!reqs.length) throw badRequest('pass path with page or edits, or pages: a list of them');
  if (reqs.length > PAGES_AT_ONCE) throw badRequest(`one call writes at most ${PAGES_AT_ONCE} pages; this one names ${reqs.length}. Write the rest in another call`);
  const ws = await personalWorkspace(ctx, p, 'author');
  const claimed = new Set<string>();
  const seen = new Set<string>();
  const plan: { clean: string; home: PageHome; before: Awaited<ReturnType<typeof pageNow>>; next: string; slug: string }[] = [];
  for (const req of reqs) {
    const revision = writeArgs(req.revision, req.page, req.edits);
    const clean = plainPath(req.path, 'path');
    if (seen.has(clean.toLowerCase())) throw badRequest(`${clean} is named twice; write each page once`);
    seen.add(clean.toLowerCase());
    const home = pageHome(clean);
    const before = await pageNow(ctx, ws, home);
    if (revision !== undefined && journalRevision(before.text) !== revision) throw new ContractRefusal(namedStaleText(clean, before.text));
    const next = composed(before.text, req.page, req.edits);
    const slug = before.at?.doc.slug ?? (await freeSlug(ctx, ws, clean, claimed));
    claimed.add(slug);
    plan.push({ clean, home, before, next, slug });
  }
  const results = await write(ctx, p, plan.map((x) => ({ address: `${ws.slug}/${x.slug}/${x.before.at?.page ?? x.home.page}`, text: `${x.next}\n`, base: x.before.version })), undefined, { surface, message: plan.length === 1 ? `write_page ${plan[0]!.clean}` : `write_page ${plan.map((x) => x.clean).join(', ')}` });
  const bySlug = new Map(results.map((r) => [r.address.slice(r.address.indexOf('/') + 1), r]));
  const written: string[] = [];
  const failed: string[] = [];
  for (const x of plan) {
    const r = bySlug.get(x.slug);
    if (!r || r.status === 'conflict' || r.status === 'refused') {
      const after = await pageNow(ctx, ws, x.home);
      if (plan.length === 1 && after.text !== x.before.text) throw new ContractRefusal(namedStaleText(x.clean, after.text));
      if (plan.length === 1) throw badRequest(r?.message ?? `${x.clean} was not saved`);
      failed.push(`${x.clean} was not written: ${after.text !== x.before.text ? 'the page changed while it was written; read it again' : (r?.message ?? 'the hub did not save it')}`);
      continue;
    }
    if (!x.before.at) await file(ctx, p, ws, x.home, x.slug, surface);
    const landed = await pageNow(ctx, ws, x.home);
    if (landed.text !== x.next) throw badRequest(`the page ${x.clean} in Vantage does not match what was written`);
    written.push(namedWrittenText(x.clean, r.link ?? `${ws.slug}/${x.slug}`, x.before.text, x.next));
  }
  if (plan.length === 1) return written[0]!;
  const head = failed.length ? `Wrote ${written.length} of ${plan.length} pages; the rest were not written.` : `Wrote ${plan.length} pages.`;
  const text = [head, ...written, ...failed].join('\n\n');
  if (failed.length) throw new ContractRefusal(text);
  return text;
}
