/**
 * The bundle door (VAN-3049): a reader whom a workspace does not let in
 * still reads the documents a bundle of theirs holds there. Only the
 * document doors open it: one document by its address, in the text verbs,
 * the API, and the viewer. A workspace's lists, records, items, and
 * comments stay closed, and in the workspace a bundle reader sees each
 * member as VAN-2012 allows: nothing restricted or marked sensitive, and a
 * held version's last passed one.
 *
 * A space's help pages open the same way (VAN-3155): whoever may file in a
 * space that names a document as its help pages reads that document there,
 * and nothing else because of it.
 */
import { mayLeaveSql } from '../areas/area.ts';
import type { Db } from '../db/db.ts';
import { scopeReaches, type Principal, type Role } from '../auth/principal.ts';
import { requireWorkspace, workspaceBySlug, type AccessibleWorkspace } from '../authz.ts';
import { HttpError } from '../http.ts';
import type { DocumentRow } from '../documents/repo.ts';
import { passedVersion } from '../access/guard.ts';

type Reader = Pick<Principal, 'userId' | 'teamIds'>;

/** Whether a bundle the reader reads holds a document in a workspace, or all of it. A dashboard it holds opens no document (VAN-5079), and it opens nothing in a restricted space or an area (VAN-2033 point 6). */
export async function bundleReachesWorkspace(db: Db, p: Reader, workspaceId: string): Promise<boolean> {
  const rows = await db.query<{ x: number }>(`select 1 as x from bundle_members m join workspaces w on w.id = m.workspace_id where m.workspace_id = $1 and m.kind <> 'dashboard' and ${mayLeaveSql('w')} and m.bundle_id in (select id from bundles_of($2, $3::text[])) limit 1`, [workspaceId, p.userId, [...p.teamIds]]);
  return rows.length > 0;
}

/** The document a caller who may file in a space reads as its help pages, by id; none where the space names none. An app files for others, and a token stays in its scope. */
export async function helpDocumentFor(db: Db, p: Principal, workspaceId: string): Promise<string | undefined> {
  if (p.module || (p.token?.kind === 'automation' && !scopeReaches(p.token.scope, workspaceId))) return undefined;
  return (await db.query<{ id: string | null }>('select help_document($1, $2, $3::text[]) as id', [workspaceId, p.userId, [...p.teamIds]]))[0]?.id ?? undefined;
}

/**
 * The workspace a document address names, for reading that document: the
 * caller's own way in, or, to read only, the bundle door or the space's help pages.
 */
export async function workspaceForDocument(db: Db, p: Principal | undefined, slug: string, role: Role): Promise<AccessibleWorkspace> {
  try {
    return await requireWorkspace(db, p, slug, role);
  } catch (err) {
    if (p && err instanceof HttpError && err.details?.['moved']) {
      // An archived mirror's documents are in its team's space now: the caller finds each there, at the role that space gives (VAN-3209).
      const row = await workspaceBySlug(db, p.orgId, slug);
      if (row) return { ...row, role: 'viewer', granted: 'viewer', mirror_live: false };
    }
    if (role !== 'viewer' || !p || !(err instanceof HttpError) || (err.status !== 403 && err.status !== 404)) throw err;
    const row = await workspaceBySlug(db, p.orgId, slug);
    const through = !row ? undefined : (await bundleReachesWorkspace(db, p, row.id)) ? 'bundle' : (await helpDocumentFor(db, p, row.id)) ? 'help' : undefined;
    if (!row || !through) throw err;
    return { ...row, role: 'viewer', granted: 'viewer', mirror_live: false, through };
  }
}

/** A document as a reader the space does not let in reads it: at its last passed version (VAN-2012). Anyone else reads its head. */
export async function asReadThrough(db: Db, ws: Pick<AccessibleWorkspace, 'through'>, doc: DocumentRow): Promise<DocumentRow> {
  if (!ws.through || !doc.head_version_id) return doc;
  const passed = await passedVersion(db, doc.id, doc.head_version_id);
  return passed === doc.head_version_id ? doc : { ...doc, head_version_id: passed };
}
