/**
 * What each document's pages and decks name in the other documents of its
 * workspace (VAN-3040), kept in the one link index (`links`, VAN-3045). A save of the document that names
 * rewrites its rows. A save of the document named reads them, to warn of
 * each page it breaks and to draw again every document that reads it. It
 * never refuses: one document's owner is never held by another's pages.
 * A tracked item linked to a box or view the save took away is named the
 * same way and left as it is: only the item's own history drops a link.
 * A link written as the path of a page file is kept beside these, by
 * `page-links.ts`: it follows the page wherever it is filed.
 */
import type { Db } from '../db/db.ts';
import type { AwayLink, PageLink } from '../render/save-facts.ts';
import { namedDocuments } from './away.ts';
import { indexPageLinks } from './page-links.ts';

/** A page in another document that names what a save took away. */
export interface BrokenLink {
  /** The naming document, as workspace/document. */
  readonly document: string;
  /** Its page or deck. */
  readonly view: string;
  readonly kind: string;
  readonly ref: string;
}

/** Writes what a document's head names in other documents of its workspace, in place of what it named before, and answers its links to page files that lead to no page. */
export async function indexLinks(tx: Db, orgId: string, workspaceId: string, documentId: string, links: readonly AwayLink[], paths: readonly PageLink[]): Promise<PageLink[]> {
  await tx.query("delete from links where source_id = $1 and rel in ('box', 'link', 'figure', 'beside')", [documentId]);
  const docs = await namedDocuments(tx, orgId, workspaceId, [...new Set(links.map((l) => l.document))]);
  const rows: { target: string; view: string; kind: string; ref: string; written: string }[] = [];
  for (const l of links) {
    const target = docs.get(l.document)?.id;
    if (target !== undefined && target !== documentId) rows.push({ target, view: l.view, kind: l.kind, ref: l.ref, written: `${l.document}>${l.ref}` });
  }
  const missing = paths.length ? await indexPageLinks(tx, { orgId, workspaceId, id: documentId }, paths) : [];
  if (!rows.length) return missing;
  const version = (await tx.query<{ head_version_id: string | null }>('select head_version_id from documents where id = $1', [documentId]))[0]?.head_version_id ?? null;
  await tx.query(
    `insert into links (org_id, source_kind, source_id, version_id, place_kind, place_id, rel, target_id, target_ref, written_as)
       select distinct $1, 'document', $2, $3, 'view', r.view, r.kind, r.target, r.ref, r.written from jsonb_to_recordset($4::jsonb) as r(target text, view text, kind text, ref text, written text)`,
    [orgId, documentId, version, JSON.stringify(rows)],
  );
  return missing;
}

/** Whether a reference still finds what it names among what the document holds. */
function stillThere(kind: string, ref: string, holds: ReadonlySet<string>): boolean {
  if (kind !== 'link') return holds.has(ref);
  const hash = ref.indexOf('#');
  if (hash >= 0) return holds.has(ref);
  const slash = ref.indexOf('/');
  return slash >= 0 ? holds.has(ref.slice(0, slash)) && holds.has(ref.slice(slash + 1)) : holds.has(ref);
}

/** The pages in other documents that name what this document no longer holds. */
export async function brokenLinks(tx: Db, documentId: string, holds: readonly string[]): Promise<BrokenLink[]> {
  const rows = await tx.query<{ ws: string; slug: string; view_id: string; kind: string; ref: string }>(
    `select w.slug as ws, d.slug, l.place_id as view_id, l.rel as kind, l.target_ref as ref from links l
       join documents d on d.id = l.source_id join workspaces w on w.id = d.workspace_id
       where l.target_id = $1 and l.rel in ('box', 'link', 'figure', 'beside') order by d.slug, l.place_id, l.target_ref`,
    [documentId],
  );
  const held = new Set(holds);
  return rows.filter((r) => !stillThere(r.kind, r.ref, held)).map((r) => ({ document: `${r.ws}/${r.slug}`, view: r.view_id, kind: r.kind, ref: r.ref }));
}

/** The documents whose pages or decks name this one. */
export async function linkingDocuments(db: Db, documentId: string): Promise<string[]> {
  return (await db.query<{ source_id: string }>("select distinct source_id from links where target_id = $1 and rel in ('box', 'link', 'figure', 'beside')", [documentId])).map((r) => r.source_id);
}

/** The documents this one's pages or decks name: a diagram's docs contract counts those pages (VAN-3110). */
export async function linkedDocuments(db: Db, documentId: string): Promise<string[]> {
  return (await db.query<{ id: string }>("select distinct target_id as id from links where source_id = $1 and source_kind = 'document' and rel in ('box', 'link', 'figure', 'beside') and target_id is not null and target_id <> $1", [documentId])).map((r) => r.id);
}

/** A page of another document that is read beside a picture of this one (VAN-3110): the picture's Story. */
export interface Story {
  readonly view: string;
  /** The document that holds the page, by its slug, and the page's view id there. */
  readonly document: string;
  readonly page: string;
  readonly title: string;
}

/** The Stories of a document's pictures, by the name of the document that holds each. */
export async function storiesOf(db: Db, documentId: string): Promise<Story[]> {
  return db.query<Story>(
    `select l.target_ref as view, d.slug as document, l.place_id as page, d.name as title from links l
       join documents d on d.id = l.source_id
       where l.target_id = $1 and l.rel = 'beside' order by d.name, l.place_id`,
    [documentId],
  );
}

/** A broken link as one line a writer reads. */
export function describeBroken(b: BrokenLink): string {
  return `${b.document} ${b.view} names ${b.kind === 'box' ? 'box' : 'view'} ${b.ref}`;
}

/** A tracked item still linked to a box or view a save took away. */
export interface StrandedLink {
  readonly item: string;
  readonly rel: string;
  readonly ref: string;
}

/** The items linked to what this document no longer holds. A retiring item is left out: taking its box away is what it asked for. */
export async function strandedItems(tx: Db, documentId: string, holds: readonly string[]): Promise<StrandedLink[]> {
  const rows = await tx.query<{ key: string; rel: string; target: string }>(
    "select i.key, l.rel, l.target from item_links l join items i on i.id = l.item_id where l.rel in ('box', 'view', 'adds', 'changes', 'proof') and l.target like $1 order by i.key, l.rel, l.target",
    [`${documentId}#%`],
  );
  const held = new Set(holds);
  return rows.map((r) => ({ item: r.key, rel: r.rel, ref: r.target.slice(r.target.indexOf('#') + 1) })).filter((r) => !held.has(r.ref));
}

/** A stranded item link as one line a writer reads. */
export function describeStranded(s: StrandedLink): string {
  return `${s.item} ${s.rel} ${s.ref}`;
}
