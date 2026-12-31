/**
 * Folders of a workspace (VAN-3110). They nest, and they are the only way
 * to group documents. A folder is found by the names from the top down to
 * it; a top folder may also hold a slug, the name a path reaches it by.
 */
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { audit, type Surface } from '../audit.ts';
import { randomId } from '../crypto.ts';

export interface FolderRow {
  readonly id: string;
  readonly name: string;
  readonly parent_id: string | null;
  readonly slug: string | null;
  /** Its place among its siblings (VAN-3046); null sorts after, by name. */
  readonly place: number | null;
  /** The page template its pages take their fields from (VAN-3046); null takes the one of the folder it sits in. */
  readonly template: string | null;
}

export interface FolderActor {
  readonly orgId: string;
  readonly who: string;
  readonly surface: Surface;
}

/** Between the names of a folder's path, as a person reads it. */
export const FOLDER_SEP = ' / ';

/** Files a document in a folder, or at the top for null. In a new folder it has no place yet, so it sorts last (VAN-3046). */
export async function fileDocument(tx: Db, documentId: string, folderId: string | null): Promise<void> {
  await tx.query('update documents set place = null, folder_id = $2 where id = $1 and folder_id is distinct from $2', [documentId, folderId]);
}

/** Every folder of a workspace. */
export async function foldersOf(db: Db, workspaceId: string): Promise<FolderRow[]> {
  return db.query<FolderRow>('select id, name, parent_id, slug, place, template from folders where workspace_id = $1 order by place nulls last, lower(name)', [workspaceId]);
}

/** Each folder's names from the top down to it, by id. */
export function folderPaths(folders: readonly FolderRow[]): Map<string, string[]> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out = new Map<string, string[]>();
  const pathOf = (f: FolderRow, seen: Set<string>): string[] => {
    const parent = f.parent_id !== null && !seen.has(f.parent_id) ? byId.get(f.parent_id) : undefined;
    return [...(parent ? pathOf(parent, new Set([...seen, f.id])) : []), f.name];
  };
  for (const f of folders) out.set(f.id, pathOf(f, new Set()));
  return out;
}

/** A folder and every folder inside it, at any depth, by id. */
export function folderTree(folders: readonly FolderRow[], root: string): Set<string> {
  const out = new Set([root]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of folders) {
      if (f.parent_id !== null && out.has(f.parent_id) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

/** The folder of that name inside `parent` (the top when null), made when there is none; a slug given is kept on one that has none. */
export async function folderIn(tx: Db, log: Logger, actor: FolderActor, workspaceId: string, parent: string | null, name: string, slug?: string): Promise<string> {
  const found = await tx.query<{ id: string; slug: string | null }>("select id, slug from folders where workspace_id = $1 and coalesce(parent_id, '') = coalesce($2, '') and lower(name) = lower($3)", [workspaceId, parent, name]);
  if (found[0]) {
    if (slug !== undefined && found[0].slug === null) await tx.query('update folders set slug = $2 where id = $1 and not exists (select 1 from folders where workspace_id = $3 and slug = $2)', [found[0].id, slug, workspaceId]);
    return found[0].id;
  }
  const id = randomId();
  const free = slug !== undefined && !(await tx.query('select 1 as x from folders where workspace_id = $1 and slug = $2', [workspaceId, slug])).length;
  await tx.query('insert into folders (id, org_id, workspace_id, parent_id, name, slug) values ($1, $2, $3, $4, $5, $6)', [id, actor.orgId, workspaceId, parent, name, free ? slug : null]);
  await audit(tx, log, { orgId: actor.orgId, who: actor.who, what: 'folder.create', surface: actor.surface, target: `workspace:${workspaceId}`, details: { folderId: id, name, ...(parent !== null ? { parent } : {}) } });
  return id;
}

/** The folder at the end of a path of names from `parent`, each made when there is none. */
export async function folderAt(tx: Db, log: Logger, actor: FolderActor, workspaceId: string, parent: string | null, names: readonly string[]): Promise<string | null> {
  let at = parent;
  for (const name of names) at = await folderIn(tx, log, actor, workspaceId, at, name);
  return at;
}
