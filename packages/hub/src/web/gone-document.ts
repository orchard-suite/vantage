/**
 * The old address of a document that became a folder (VAN-3110). Each of
 * its pages is a document of its own now, and the folder keeps the slug
 * the document had. A link that names a page by `?view=` is sent to the
 * document that holds it; one that names it after `#`, which never
 * reaches the hub, gets a page that reads it there; a link to the
 * document alone opens the folder.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { WorkspaceRow } from '../authz.ts';
import { movedViews } from '../identity/resolve.ts';
import { thingAt } from '../identity/things.ts';
import { page } from './html.ts';

export interface GoneDocument {
  /** The folder that stands in its place, as a path of the hub. */
  readonly folder: string;
  /** Where each page it held is now, by the view id it had there. */
  readonly views: Readonly<Record<string, string>>;
}

/** What a slug of a workspace sends its readers to, when the document that held it became a folder. */
export async function goneDocument(db: Db, ws: WorkspaceRow, slug: string): Promise<GoneDocument | undefined> {
  const folder = await maybe<{ id: string }>(db, 'select id from folders where workspace_id = $1 and slug = $2', [ws.id, slug]);
  if (!folder) return undefined;
  const was = await thingAt(db, ws.org_id, ['document'], ws.id, slug);
  const views = was && was.thing.deleted_at !== null ? await movedViews(db, ws.org_id, was.thing.id) : {};
  return { folder: `/w/${encodeURIComponent(ws.slug)}?tab=documents&folder=${encodeURIComponent(folder.id)}`, views };
}

/** A page that reads the view a link named after `#` and goes to the document that holds it, or to the folder. */
export function gonePage(gone: GoneDocument, nonce: string): string {
  const data = JSON.stringify(gone).replace(/</g, '\\u003c');
  const script = `var g=${data};var v=decodeURIComponent(location.hash.slice(1).split('/')[0]||'');location.replace(g.views[v]?g.views[v]+location.hash:g.folder);`;
  return page('Moved', `<p class="hint">This document is a folder now. <a href="${gone.folder.replace(/&/g, '&amp;')}">Open the folder</a>.</p>`, nonce, script);
}
