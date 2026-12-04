/**
 * The link index (VAN-3040): what each document's pages and decks name in
 * the other documents of its workspace. A save of the document that names
 * rewrites its rows. A save of the document named reads them, to warn of
 * each page it breaks and to draw again every document that reads it. It
 * never refuses: one document's owner is never held by another's pages.
 * A tracked item linked to a box or view the save took away is named the
 * same way and left as it is: only the item's own history drops a link.
 */
import type { Db } from '../db/db.ts';
import type { AwayLink } from '../render/save-facts.ts';
import { documentBySlug } from './repo.ts';
import { documentMovedTo } from '../identity/resolve.ts';

/** A page in another document that names what a save took away. */
export interface BrokenLink {
  /** The naming document, as workspace/document. */
  readonly document: string;
  /** Its page or deck. */
  readonly view: string;
  readonly kind: string;
  readonly ref: string;
}

/** Writes what a document's head names in other documents of its workspace, in place of what it named before. */
export async function indexLinks(tx: Db, orgId: string, workspaceId: string, documentId: string, links: readonly AwayLink[]): Promise<void> {
  await tx.query('delete from document_links where document_id = $1', [documentId]);
  const ids = new Map<string, string | undefined>();
  const idOf = async (slug: string): Promise<string | undefined> => {
    if (!ids.has(slug)) {
      const moved = (await documentBySlug(tx, workspaceId, slug)) ? slug : (await documentMovedTo(tx, orgId, workspaceId, slug))?.split('/')[1];
      ids.set(slug, moved ? (await documentBySlug(tx, workspaceId, moved))?.id : undefined);
    }
    return ids.get(slug);
  };
  const rows: { target: string; view: string; kind: string; ref: string }[] = [];
  for (const l of links) {
    const target = await idOf(l.document);
    if (target !== undefined && target !== documentId) rows.push({ target, view: l.view, kind: l.kind, ref: l.ref });
  }
  if (!rows.length) return;
  await tx.query(
    `insert into document_links (document_id, target_document_id, view_id, kind, ref)
       select $1, r.target, r.view, r.kind, r.ref from jsonb_to_recordset($2::jsonb) as r(target text, view text, kind text, ref text)
       on conflict do nothing`,
    [documentId, JSON.stringify(rows)],
  );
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
    `select w.slug as ws, d.slug, l.view_id, l.kind, l.ref from document_links l
       join documents d on d.id = l.document_id join workspaces w on w.id = d.workspace_id
       where l.target_document_id = $1 order by d.slug, l.view_id, l.ref`,
    [documentId],
  );
  const held = new Set(holds);
  return rows.filter((r) => !stillThere(r.kind, r.ref, held)).map((r) => ({ document: `${r.ws}/${r.slug}`, view: r.view_id, kind: r.kind, ref: r.ref }));
}

/** The documents whose pages or decks name this one. */
export async function linkingDocuments(db: Db, documentId: string): Promise<string[]> {
  return (await db.query<{ document_id: string }>('select distinct document_id from document_links where target_document_id = $1', [documentId])).map((r) => r.document_id);
}

/** The documents this one's pages or decks name: a diagram's docs contract counts those pages (VAN-3110). */
export async function linkedDocuments(db: Db, documentId: string): Promise<string[]> {
  return (await db.query<{ id: string }>('select distinct target_document_id as id from document_links where document_id = $1 and target_document_id <> $1', [documentId])).map((r) => r.id);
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
    `select l.ref as view, d.slug as document, l.view_id as page, d.name as title from document_links l
       join documents d on d.id = l.document_id
       where l.target_document_id = $1 and l.kind = 'beside' order by d.name, l.view_id`,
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
