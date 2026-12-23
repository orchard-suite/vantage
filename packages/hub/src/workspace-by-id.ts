/**
 * A workspace by its id, read once a request (VAN-3123): the ids asked in
 * the same turn go in one statement, and a page that names a space's slug
 * or scope for each thing it draws reads the space once.
 */
import type { Db } from './db/db.ts';
import { byId } from './load/loader.ts';
import type { WorkspaceRow } from './authz.ts';

export function workspaceById(db: Db, id: string): Promise<WorkspaceRow | undefined> {
  return byId('workspace', id, ['workspaces'], async (ids) => new Map((await db.query<WorkspaceRow>('select * from workspaces where id = any($1::text[])', [[...ids]])).map((w) => [w.id, w])));
}
