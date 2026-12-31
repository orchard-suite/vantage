/**
 * Reading a space's tree and moving things in it (VAN-3046). A move files a
 * folder or a document into another folder, at a place among what is there,
 * and changes no address: a document's address names its space and its slug,
 * and a folder's id never changes. A page dropped onto a page nests under
 * it: a folder takes the page's name and place and holds the page first, the
 * shape a mirrored Confluence page with children has.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { audit } from '../audit.ts';
import { whoOf } from '../decisions/write.ts';
import { badRequest, notFound } from '../http.ts';
import { FOLDER_NAME_MAX, FolderModel, folderLabel, hiddenFolders } from './folder-moves.ts';
import { folderIn, foldersOf } from './folders.ts';
import { listDocuments, type DocumentRow } from './repo.ts';
import type { DocumentForm } from './form-words.ts';
import { documentKey, folderKey, idOf, isFolder, orderWith, siblings, treeOf, type TreeKey, type TreeNode, type TreeRow } from './tree-model.ts';

/** One line of a space's tree, as its reader sees it. */
export interface SpaceRow extends TreeRow {
  readonly slug?: string;
  readonly form?: DocumentForm;
}

/** Every folder and document of a space, seen by no reader in particular: what a move orders among. */
export async function treeRows(db: Db, workspaceId: string): Promise<TreeRow[]> {
  const [folders, docs] = [await foldersOf(db, workspaceId), await listDocuments(db, workspaceId)];
  return [...folders.map((f) => ({ key: folderKey(f.id), name: f.name, parent: f.parent_id, place: f.place })), ...docs.map((d) => ({ key: documentKey(d.id), name: d.name, parent: d.folder_id, place: d.place }))];
}

/** A space's tree, and what stands beside it (VAN-3046): the documents nobody looks for there, each still open by its address. */
export interface SpaceTree {
  readonly nodes: readonly TreeNode<SpaceRow>[];
  /** Kept and no longer in use, by name. */
  readonly archived: readonly SpaceRow[];
  /** Written for agents, by name. */
  readonly agents: readonly SpaceRow[];
}

/** The space's tree as this reader sees it. A page that walks a picture is that picture's Story, and a kind or a style is setup: none is a line of the tree. */
export async function readTree(ctx: AppContext, p: Principal, ws: AccessibleWorkspace): Promise<SpaceTree> {
  const folders = await foldersOf(ctx.db, ws.id);
  const [hidden, docs, stories] = await Promise.all([
    hiddenFolders(ctx.db, p, ws.id, folders),
    listDocuments(ctx.db, ws.id, p),
    ctx.db.query<{ id: string }>("select distinct l.source_id as id from links l join documents d on d.id = l.source_id where d.workspace_id = $1 and l.rel = 'beside'", [ws.id]),
  ]);
  const story = new Set(stories.map((s) => s.id));
  const line = (d: DocumentRow): SpaceRow => ({ key: documentKey(d.id), name: d.name, parent: d.folder_id, place: d.place, slug: d.slug, ...(d.form ? { form: d.form } : {}) });
  const shown = docs.filter((d) => d.form !== 'kind' && d.form !== 'style' && !story.has(d.id));
  const byName = (rows: readonly DocumentRow[]): SpaceRow[] => rows.map(line).sort((a, b) => a.name.localeCompare(b.name));
  return {
    nodes: treeOf([...folders.filter((f) => !hidden.has(f.id)).map((f): SpaceRow => ({ key: folderKey(f.id), name: f.name, parent: f.parent_id, place: f.place })), ...shown.filter((d) => !d.archived && !d.for_agents).map(line)]),
    archived: byName(shown.filter((d) => d.archived)),
    agents: byName(shown.filter((d) => d.for_agents && !d.archived)),
  };
}

const Key = z.custom<TreeKey>((v) => typeof v === 'string' && /^(folder|document):[^:]+$/.test(v), 'folder:<id> or document:<id>');
export const TreeMoveSchema = z.object({ thing: Key, into: Key.nullable(), before: Key.nullish() }).strict();
export type TreeMove = z.output<typeof TreeMoveSchema>;

/** One order at a time in a space, so two moves at once never number from the same old order. */
export async function lockTree(tx: Db, workspaceId: string): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`vantage.tree.${workspaceId}`]);
}

/** Puts a thing in a folder, just before another thing there, or last; every thing there takes its number. */
export async function place(tx: Db, workspaceId: string, thing: TreeKey, parent: string | null, before: TreeKey | null): Promise<void> {
  if (!isFolder(thing)) await tx.query('update documents set folder_id = $3 where workspace_id = $1 and id = $2 and folder_id is distinct from $3', [workspaceId, idOf(thing), parent]);
  const keys = orderWith(await treeRows(tx, workspaceId), thing, parent, before);
  const numbers = JSON.stringify(keys.map((key, i) => ({ id: idOf(key), folder: isFolder(key), n: i + 1 })));
  await tx.query('update folders f set place = r.n from jsonb_to_recordset($2::jsonb) as r(id text, folder boolean, n int) where r.folder and f.id = r.id and f.workspace_id = $1 and f.place is distinct from r.n', [workspaceId, numbers]);
  await tx.query('update documents d set place = r.n from jsonb_to_recordset($2::jsonb) as r(id text, folder boolean, n int) where not r.folder and d.id = r.id and d.workspace_id = $1 and d.place is distinct from r.n', [workspaceId, numbers]);
}

/** Moves one thing in the tree. Answers the folder it sits in now. */
export async function moveInTree(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, move: TreeMove): Promise<{ readonly thing: TreeKey; readonly into: TreeKey | null; readonly path: string }> {
  const { thing, into, before = null } = move;
  if (thing === into || thing === before) throw badRequest('a thing is not moved into or before itself');
  const who = whoOf(p);
  const actor = { orgId: p.orgId, who, surface: p.surface };
  const shown = new Map((await listDocuments(ctx.db, ws.id, p)).map((d) => [d.id, d]));
  const documentAt = (key: TreeKey) => {
    const d = shown.get(idOf(key));
    if (!d) throw notFound('document');
    return d;
  };
  const done = await ctx.db.transaction(async (tx) => {
    await lockTree(tx, ws.id);
    let parent: string | null = null;
    if (into && !isFolder(into)) {
      const page = documentAt(into);
      const name = page.name.replace(/\s*\/\s*/g, ' - ').slice(0, FOLDER_NAME_MAX).trim();
      const home = (await foldersOf(tx, ws.id)).find((f) => f.id === page.folder_id);
      // A page that already heads a folder of its own name takes the thing in there.
      if (home && home.name.toLowerCase() === name.toLowerCase()) parent = home.id;
      else {
        parent = await folderIn(tx, ctx.log, actor, ws.id, page.folder_id, name);
        await place(tx, ws.id, folderKey(parent), page.folder_id, into);
        await place(tx, ws.id, into, parent, siblings(await treeRows(tx, ws.id), parent)[0]?.key ?? null);
      }
    } else if (into) parent = idOf(into);
    const model = await FolderModel.load(tx, p, ws);
    if (parent !== null) model.locate(`x/${parent}`);
    if (isFolder(thing)) {
      const id = model.locate(`x/${idOf(thing)}`);
      const now = model.namesOf(id);
      const to = [...model.namesOf(parent), now.at(-1)!];
      if (to.join('\n') !== now.join('\n')) {
        model.move(id, to);
        await model.write(tx, actor, ctx.log);
      }
    } else documentAt(thing);
    await place(tx, ws.id, thing, parent, before);
    const path = folderLabel(model.namesOf(parent));
    await audit(tx, ctx.log, { orgId: p.orgId, who, what: 'tree.move', surface: p.surface, target: `workspace:${ws.id}`, details: { thing, into: parent === null ? null : folderKey(parent), before, path } });
    return { thing, into: parent === null ? null : folderKey(parent), path };
  });
  ctx.log.info('tree.moved', { workspaceId: ws.id, thing, into: done.into, by: p.userId });
  return done;
}
