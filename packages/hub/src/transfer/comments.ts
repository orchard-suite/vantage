/**
 * The comments on a workspace's documents and records, in its export
 * (VAN-3045). An import keeps each comment's id, on the document or record
 * that came in with its own id.
 */
import type { Db } from '../db/db.ts';
import { HUB_DIR, idTaken, insertRow, rowsOf, type JsonRow, type KeptLine, type People } from './rows.ts';

export const COMMENTS_PATH = `${HUB_DIR}/comments.json`;

export async function exportComments(db: Db, workspaceId: string): Promise<JsonRow[]> {
  return rowsOf(
    db,
    'comments',
    `(document_id in (select id from documents where workspace_id = $1) or decision_id in (select d.id from decisions d join decision_registries r on r.id = d.registry_id where r.workspace_id = $1)) order by created_at, id`,
    [workspaceId],
  );
}

export async function importComments(db: Db, orgId: string, workspaceId: string, rows: readonly JsonRow[], people: People): Promise<KeptLine[]> {
  const lines: KeptLine[] = [];
  for (const row of rows) {
    const id = String(row['id']);
    const on = row['document_id'] ?? row['decision_id'];
    const name = `comment-${id}`;
    if ((await db.query('select 1 as x from comments where id = $1', [id])).length) {
      lines.push({ kind: 'comment', name, status: (await db.query('select 1 as x from things where id = $1 and workspace_id = $2', [id, workspaceId])).length ? 'exists' : 'refused' });
      continue;
    }
    if (await idTaken(db, id)) {
      lines.push({ kind: 'comment', name, status: 'refused', why: `its id ${id} is held by another thing in this hub` });
      continue;
    }
    if (!(await db.query('select 1 as x from things where id = $1 and org_id = $2 and workspace_id = $3 and deleted_at is null', [on, orgId, workspaceId])).length) {
      lines.push({ kind: 'comment', name, status: 'refused', why: 'what it is on did not come in with its id' });
      continue;
    }
    const replyTo = row['reply_to'] && (await db.query('select 1 as x from comments where id = $1', [row['reply_to']])).length ? row['reply_to'] : null;
    await insertRow(db, 'comments', people.map({ ...row, org_id: orgId, reply_to: replyTo }));
    lines.push({ kind: 'comment', name, status: 'kept' });
  }
  return lines;
}
