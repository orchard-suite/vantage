/**
 * The journal contract's pages in a personal workspace (JNL-3001): a page
 * keeps the path the contract names it by, and the first folder of that
 * path names the pages document that holds it. `projects/x.md` is page
 * `pages/x.md` of the document `projects`; `career/goals/2027.md` is
 * `pages/goals/2027.md` of `career`. A page with no folder, and the
 * `_system/` folder, live in `ops`. A new top-level folder is a new pages
 * document, made when its first page is written. docs/pages.md in the
 * journal plugin is the contract; the plugin's path rules hold here too.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { badRequest } from '../http.ts';
import { readPage } from '../documents/pages.ts';
import { documentBySlug, headVersion, listDocuments } from '../documents/repo.ts';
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

/** A page's text as it stands, trimmed; empty when its document or page is missing. */
async function pageNow(ctx: AppContext, ws: AccessibleWorkspace, home: PageHome): Promise<{ text: string; version: string | undefined }> {
  const doc = await documentBySlug(ctx.db, ws.id, home.document);
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!head) return { text: '', version: undefined };
  return { text: ((await readPage(ctx, head, home.page)) ?? '').trim(), version: head.id };
}

/** Whether a listed path sits under a folder: the whole workspace, or the folder and everything below it. */
const under = (path: string, dir: string): boolean => dir === '.' || path.toLowerCase().startsWith(`${dir.toLowerCase()}/`);

/** list_pages: every page of every pages document in the caller's workspace, by its contract path, under a folder. */
export async function listPages(ctx: AppContext, p: Principal, dir: string | undefined): Promise<string> {
  const clean = dir?.trim() ? plainPath(dir, 'dir') : '.';
  const ws = await personalWorkspace(ctx, p, 'viewer');
  const listed: { path: string; revision: string }[] = [];
  for (const doc of await listDocuments(ctx.db, ws.id)) {
    const head = await headVersion(ctx.db, doc);
    if (!head || !isPagesDocument(head.yaml)) continue;
    for (const page of pagePaths(head)) {
      const path = pathOf(doc.slug, page);
      if (path && under(path, clean)) listed.push({ path, revision: journalRevision((await readPage(ctx, head, page)) ?? '') });
    }
  }
  listed.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return listText(clean, listed);
}

/** read_page: one page by its contract path; a page not written yet reads as empty. */
export async function readContractPage(ctx: AppContext, p: Principal, path: string): Promise<string> {
  const clean = plainPath(path, 'path');
  const ws = await personalWorkspace(ctx, p, 'viewer');
  return namedPageText(clean, (await pageNow(ctx, ws, pageHome(clean))).text);
}

/** A refusal whose text is the whole answer the contract gives, page included. */
export class ContractRefusal extends Error {}

/** write_page: one page by its contract path, against the revision its writer read; makes its document when it is the first. */
export async function writeContractPage(ctx: AppContext, p: Principal, req: { readonly path: string; readonly revision?: string | undefined; readonly page?: string | undefined; readonly edits?: readonly Edit[] | undefined }, surface: Surface): Promise<string> {
  const revision = writeArgs(req.revision, req.page, req.edits);
  const clean = plainPath(req.path, 'path');
  const home = pageHome(clean);
  const ws = await personalWorkspace(ctx, p, 'author');
  const now = await pageNow(ctx, ws, home);
  if (journalRevision(now.text) !== revision) throw new ContractRefusal(namedStaleText(clean, now.text));
  const next = composed(now.text, req.page, req.edits);
  const [r] = await write(ctx, p, [{ address: `${ws.slug}/${home.document}/${home.page}`, text: `${next}\n`, base: now.version }], undefined, { surface, message: `write_page ${clean}` });
  if (!r || r.status === 'conflict' || r.status === 'refused') {
    const after = await pageNow(ctx, ws, home);
    if (after.text !== now.text) throw new ContractRefusal(namedStaleText(clean, after.text));
    throw badRequest(r?.message ?? `${clean} was not saved`);
  }
  const landed = await pageNow(ctx, ws, home);
  if (landed.text !== next) throw badRequest(`the page ${clean} in Vantage does not match what was written`);
  return namedWrittenText(clean, now.text, next);
}
