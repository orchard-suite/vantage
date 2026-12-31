/**
 * A workspace by its id. One of the request's organization comes from the
 * spaces its process holds (VAN-3123 point 4); any other is read once a
 * request, and the ids asked in the same turn go in one statement.
 */
import type { Db } from './db/db.ts';
import { byId } from './load/loader.ts';
import type { WorkspaceRow } from './authz.ts';
import { requestOrg, spaces, type Spaces } from './shared/facts.ts';

export async function workspaceById(db: Db, id: string): Promise<WorkspaceRow | undefined> {
  const held = (await heldSpacesOf(db, id))?.byId.get(id);
  return held ?? byId('workspace', id, ['workspaces'], async (ids) => new Map((await db.query<WorkspaceRow>('select * from workspaces where id = any($1::text[])', [[...ids]])).map((w) => [w.id, w])));
}

/** Whether a space is a person's own. */
export const inOwnSpace = async (db: Db, id: string): Promise<boolean> => (await workspaceById(db, id))?.kind === 'personal';

/** The spaces the process holds for the request's organization, when that organization holds this space; none for work that is no request, or a space of another. */
export async function heldSpacesOf(db: Db, id: string): Promise<Spaces | undefined> {
  const org = requestOrg();
  const held = org ? await spaces(db, org) : undefined;
  return held?.byId.has(id) ? held : undefined;
}
