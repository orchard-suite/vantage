/**
 * What a steward pulled off a bundle's public sites (VAN-3089): a
 * workspace, a document, or one page of one, by address. A pull takes it
 * off every site of the bundle at once, and it stays off, through every
 * later send, until a steward releases it.
 */
import type { Db } from '../db/db.ts';
import { badRequest, notFound } from '../http.ts';
import { documentsIn } from '../bundles/contents.ts';

export interface Hold {
  readonly address: string;
  readonly workspace_id: string;
  readonly document_id: string | null;
  readonly page: string | null;
  readonly who: string;
  readonly at: Date;
}

export async function holdsOf(db: Db, bundleId: string): Promise<Hold[]> {
  return db.query<Hold>('select address, workspace_id, document_id, page, who, at from site_holds where bundle_id = $1 order by at', [bundleId]);
}

/** What the holds leave of one document: nothing, or every page but those cut. */
export function heldOf(holds: readonly Hold[], doc: { readonly id: string; readonly workspace_id: string }): 'out' | readonly string[] {
  if (holds.some((h) => h.workspace_id === doc.workspace_id && (h.document_id === null || (h.document_id === doc.id && h.page === null)))) return 'out';
  return holds.filter((h) => h.document_id === doc.id && h.page !== null).map((h) => h.page!);
}

/** Holds a thing the bundle carries off its sites; answers the address as kept. */
export async function hold(db: Db, bundle: { readonly id: string; readonly org_id: string }, address: string, who: string): Promise<string> {
  const parts = address.split('/').filter(Boolean);
  if (!parts.length) throw badRequest('pull names a workspace, a document, or a page: shop, shop/guide, or shop/guide/pages/x.md');
  if (parts.length > 2 && parts[2] !== 'pages') throw badRequest(`${address} is not a page: a page is <workspace>/<document>/pages/<file>.md`);
  const held = (await documentsIn(db, bundle.id)).filter((d) => d.workspace === parts[0] && (parts.length === 1 || d.slug === parts[1]));
  if (!held.length) throw notFound(`${parts.slice(0, 2).join('/')} in this bundle`);
  const ws = (await db.query<{ id: string }>('select id from workspaces where org_id = $1 and slug = $2', [bundle.org_id, parts[0]]))[0]!;
  const doc = parts.length > 1 ? held[0]!.id : null;
  const page = parts.length > 2 ? parts.slice(2).join('/') : null;
  const kept = parts.join('/');
  await db.query('insert into site_holds (bundle_id, address, workspace_id, document_id, page, who) values ($1, $2, $3, $4, $5, $6) on conflict (bundle_id, address) do nothing', [bundle.id, kept, ws.id, doc, page, who]);
  return kept;
}

/** Lets a held thing back onto the sites; false when nothing was held there. */
export async function release(db: Db, bundleId: string, address: string): Promise<boolean> {
  const kept = address.split('/').filter(Boolean).join('/');
  return (await db.query<{ address: string }>('delete from site_holds where bundle_id = $1 and address = $2 returning address', [bundleId, kept])).length > 0;
}
