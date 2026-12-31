/**
 * What a bundle holds, worked out from its members at the moment of
 * asking: every document a workspace, folder, document, or page member
 * reaches, through the bundles it holds at any depth. A page member
 * reaches its document for only that page; the reader's narrowing
 * (VAN-2012) keeps the rest of the document from them. It reaches nothing in
 * a restricted space or an area, however a member came to sit there (VAN-2033
 * point 6).
 */
import { mayLeaveSql } from '../areas/area.ts';
import type { Db } from '../db/db.ts';

export interface HeldDocument {
  readonly id: string;
  readonly slug: string;
  readonly workspace_id: string;
  readonly workspace: string;
  readonly head_version_id: string | null;
}

const BUNDLES_UNDER = `with recursive under(id, d) as (
    select $1::text, 0
    union select m.target, u.d + 1 from bundle_members m join under u on m.bundle_id = u.id where m.kind = 'bundle' and u.d < 16
  )`;

/** Every document a bundle holds, whole or by a page, at any depth, by workspace and name. */
export async function documentsIn(db: Db, bundleId: string): Promise<HeldDocument[]> {
  return db.query<HeldDocument>(
    `${BUNDLES_UNDER},
     members as (select m.kind, m.target from bundle_members m where m.bundle_id in (select id from under)),
     folders_under(id, d) as (
       select f.id, 0 from folders f where f.id in (select target from members where kind = 'folder')
       union select f.id, u.d + 1 from folders f join folders_under u on f.parent_id = u.id where u.d < 64
     )
     select distinct d.id, d.slug, d.workspace_id, w.slug as workspace, d.head_version_id, w.slug || '/' || d.slug as address
       from documents d join workspaces w on w.id = d.workspace_id
      where ${mayLeaveSql('w')} and (d.id in (select target from members where kind = 'document')
         or d.workspace_id in (select target from members where kind = 'workspace')
         or d.folder_id in (select id from folders_under)
         or d.id in (select t.home_id from things t where t.id in (select target from members where kind = 'page') and t.deleted_at is null))
      order by address`,
    [bundleId],
  );
}

/** The bundles that hold a document, directly or through a bundle that holds them. */
export async function bundlesHolding(db: Db, documentId: string): Promise<{ id: string; slug: string; name: string; org_id: string }[]> {
  return db.query(
    `with recursive doc as (select d.id, d.workspace_id, d.folder_id from documents d join workspaces w on w.id = d.workspace_id where d.id = $1 and ${mayLeaveSql('w')}),
     folders_up(id, d) as (
       select folder_id, 0 from doc where folder_id is not null
       union select f.parent_id, u.d + 1 from folders f join folders_up u on f.id = u.id where f.parent_id is not null and u.d < 64
     ),
     direct as (
       select m.bundle_id as id from bundle_members m, doc
        where (m.kind = 'document' and m.target = doc.id)
           or (m.kind = 'workspace' and m.target = doc.workspace_id)
           or (m.kind = 'folder' and m.target in (select id from folders_up))
           or (m.kind = 'page' and exists (select 1 from things t where t.id = m.target and t.home_id = doc.id and t.deleted_at is null))
     ),
     holding(id, d) as (
       select id, 0 from direct
       union select m.bundle_id, h.d + 1 from bundle_members m join holding h on m.kind = 'bundle' and m.target = h.id where h.d < 16
     )
     select b.id, b.slug, b.name, b.org_id from bundles b where b.id in (select id from holding) order by b.slug`,
    [documentId],
  );
}
