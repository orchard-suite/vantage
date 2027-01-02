/**
 * The help pages of a space (VAN-3155): one document its owner names in its
 * settings (`help`, kept by the document's id, so a rename or a new address
 * never loses it). Everyone who may file in the space reads it through
 * bundles/door.ts, and nothing else there. Here is what it says to a
 * reader, a page at a time, as they may read it.
 */
import { parse } from 'yaml';
import { narrowPage, narrowYaml, narrowingKey, shownPages } from '../access/narrow.ts';
import { readerNarrowing } from '../access/narrowing.ts';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { readPage } from '../documents/pages.ts';
import { badRequest, HttpError } from '../http.ts';
import { documentLink, pageLink } from '../text/links.ts';
import { pagePaths, requireDocumentAt } from '../text/things.ts';
import type { Said } from './closest.ts';

/** A space's help pages, as its settings and its outline name them. */
export interface HelpDocument {
  readonly slug: string;
  readonly name: string;
}

/** The document a space names as its help pages, while it is one of the space's own. */
export async function helpDocument(db: Db, workspaceId: string): Promise<HelpDocument | undefined> {
  return maybe<HelpDocument>(db, "select d.slug, d.name from workspaces w join documents d on d.id = w.settings ->> 'help' and d.workspace_id = w.id where w.id = $1", [workspaceId]);
}

/** A document's head version holds a page of words. */
const PAGED = "exists (select 1 from versions v, jsonb_array_elements(v.attachments) a where v.id = d.head_version_id and a ->> 'path' ilike '%.md')";

/** The documents of a space that hold pages, by name: what its owner may name as its help. */
export const pagedDocuments = (db: Db, workspaceId: string): Promise<HelpDocument[]> => db.query<HelpDocument>(`select d.slug, d.name from documents d where d.workspace_id = $1 and ${PAGED} order by lower(d.name), d.slug`, [workspaceId]);

/** The id of the document a caller names as a space's help pages, by its slug there or its address. */
export async function keptHelp(db: Db, ws: { readonly id: string; readonly slug: string }, named: string): Promise<string> {
  const slug = named.startsWith(`${ws.slug}/`) ? named.slice(ws.slug.length + 1) : named;
  const doc = await maybe<{ id: string; pages: boolean }>(
    db,
    `select d.id, ${PAGED} as pages from documents d where d.workspace_id = $1 and d.slug = $2`,
    [ws.id, slug],
  );
  if (!doc) throw badRequest(`${ws.slug} has no document ${slug}; its help pages are one document of its own`);
  if (!doc.pages) throw badRequest(`${ws.slug}/${slug} has no pages; help is a document with at least one page of words`);
  return doc.id;
}

export interface HelpPage {
  readonly title: string;
  /** What it is about, where its document says so. */
  readonly line?: string;
  /** Where a person opens it. */
  readonly href: string;
  /** Where an agent reads it. */
  readonly address: string;
}

/** A page with its words, to hold what someone asks against. */
export interface SaidPage extends HelpPage {
  readonly says: readonly Said[];
  /** Its words, as its reader may read them. */
  readonly text: string;
}

interface View {
  readonly id?: unknown;
  readonly kind?: unknown;
  readonly title?: unknown;
  readonly line?: unknown;
  readonly file?: unknown;
}

/** Pages read lately, by the version and the narrowing they are of: a person's typing asks for them again and again between two writes. */
const held = new Map<string, readonly SaidPage[]>();
const HELD_MAX = 60;

const HEADING = /^#{1,6}\s+(.+?)\s*(?:\{#[^}]+\})?\s*$/gm;

/** Every page of a space's help as its reader may read it, in the document's order; none where the space names none, or they may not read it. */
export async function helpPages(ctx: AppContext, p: Principal, ws: { readonly id: string; readonly slug: string }): Promise<readonly SaidPage[]> {
  const named = await helpDocument(ctx.dbRead, ws.id);
  if (!named) return [];
  const at = await requireDocumentAt(ctx, p, { workspace: ws.slug, document: named.slug }, 'viewer').catch((err: unknown) => {
    // An app, or a page kept from this reader, is answered as a space with no help.
    if (err instanceof HttpError && (err.status === 403 || err.status === 404)) return undefined;
    throw err;
  });
  if (!at) return [];
  const { doc, head } = at;
  const n = await readerNarrowing(ctx.dbRead, p, doc);
  const key = `${ws.slug}/${doc.slug}@${head.id}|${narrowingKey(n)}`;
  const had = held.get(key);
  if (had) return had;
  const yaml = narrowYaml(n, head.yaml);
  const listed = (parse(yaml) as { views?: unknown } | null)?.views;
  const views = Array.isArray(listed) ? (listed as View[]) : [];
  const guide = /^guide:/m.test(yaml);
  const pages: { page: HelpPage; heads: string; text: string }[] = [];
  const paths = shownPages(n, pagePaths(head));
  const order = views.flatMap((v) => (typeof v?.file === 'string' && paths.includes(v.file) ? [v.file] : []));
  for (const path of new Set([...order, ...paths])) {
    const text = narrowPage(n, path, (await readPage(ctx, head, path)) ?? '') ?? '';
    const heads = [...text.matchAll(HEADING)].map((m) => m[1]!);
    const view = views.find((v) => v?.file === path);
    const title = typeof view?.title === 'string' ? view.title : (heads[0] ?? path.replace(/^.*\//, '').replace(/\.md$/i, ''));
    const line = typeof view?.line === 'string' ? view.line.replace(/\s+/g, ' ').trim() : '';
    const href = guide && typeof view?.id === 'string' ? `${documentLink(ctx, ws.slug, doc.slug)}?view=${encodeURIComponent(view.id)}` : pageLink(ctx, ws.slug, doc.slug, yaml, path);
    pages.push({ page: { title, ...(line ? { line } : {}), href, address: `${ws.slug}/${doc.slug}/${path}` }, heads: `${line}\n${heads.join('\n')}`, text });
  }
  const stems = await stemsOf(ctx.dbRead, pages.flatMap((x) => [x.page.title, x.heads, x.text]));
  const out = pages.map((x, i) => ({ ...x.page, text: x.text, says: [{ stems: stems[i * 3]!, counts: 1 }, { stems: stems[i * 3 + 1]!, counts: 0.8 }, { stems: stems[i * 3 + 2]!, counts: 0.5 }] }));
  if (held.size >= HELD_MAX) held.delete(held.keys().next().value!);
  held.set(key, out);
  return out;
}

/** The most of one text its words are read from: what follows says little more of what it is about. */
const READ_CHARS = 100_000;

/** The stems of each text, in their order. */
export async function stemsOf(db: Db, texts: readonly string[]): Promise<string[][]> {
  if (!texts.length) return [];
  const rows = await db.query<{ stems: string[] }>("select tsvector_to_array(to_tsvector('english', t)) as stems from unnest($1::text[]) with ordinality x(t, n) order by n", [texts.map((t) => t.slice(0, READ_CHARS))]);
  return rows.map((r) => r.stems);
}
