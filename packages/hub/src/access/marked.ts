/** Whether a thing carries a sensitive mark (VAN-2012): its own, or one on what holds it or on a part of it. */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';

/**
 * What is marked sensitive about a thing in a space, in words; undefined when nothing is. The space it
 * sits in counts for anything, and for a document also itself, each folder above it, and each page
 * and section in it.
 */
export async function markedSensitive(db: Db, workspaceId: string, documentId?: string): Promise<string | undefined> {
  const row = await maybe<{ kind: string }>(
    db,
    `with recursive up(id, depth) as (
       select folder_id, 0 from documents where id = $2 and folder_id is not null
       union all select f.parent_id, up.depth + 1 from folders f join up on f.id = up.id where f.parent_id is not null and up.depth < 64
     )
     select s.target_kind as kind from sensitive_marks s
      where (s.target_kind = 'workspace' and s.target_id = $1)
         or (s.target_kind = 'document' and s.target_id = $2)
         or (s.target_kind = 'folder' and s.target_id in (select id from up))
         or (s.target_kind in ('page', 'section') and exists (select 1 from things t left join things page on page.id = t.home_id where t.id = s.target_id and t.deleted_at is null and (t.home_id = $2 or page.home_id = $2)))
      limit 1`,
    [workspaceId, documentId ?? null],
  );
  if (!row) return undefined;
  return { workspace: 'its space', document: 'it', folder: 'a folder it sits in', page: 'a page in it', section: 'a section in it' }[row.kind];
}
