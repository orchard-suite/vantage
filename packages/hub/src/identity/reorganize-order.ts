/**
 * The order of a space's tree, as a reorganization sets it (VAN-3046): a
 * step's `before` puts its thing just before another that sits beside it,
 * or last. Orders run once every folder and document is where the plan
 * files it, in the plan's order. Undoing files everything back first, then
 * puts each thing before what came after it, the last one first, so each
 * finds its neighbour already home.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { FolderModel } from '../documents/folder-moves.ts';
import { lockTree, place, treeRows } from '../documents/tree.ts';
import { documentKey, folderKey, idOf, isFolder, siblings, type TreeKey, type TreeRow } from '../documents/tree-model.ts';

/** One thing a plan puts at a place, and the space it is in. */
export interface Ordering {
  readonly workspace: { readonly id: string; readonly slug: string };
  readonly thing: TreeKey;
  /** How the plan names the thing. */
  readonly name: string;
  /** What the step says it goes before; empty for last. */
  readonly before: string;
}

export interface PlacedOrdering extends Ordering {
  readonly parent: string | null;
  readonly next: TreeKey | null;
}

/** A thing's new folder, by model id, when the plan files it. */
export type Filed = ReadonlyMap<TreeKey, { readonly workspaceId: string; readonly parent: string | null; readonly slug: string }>;

interface Named extends TreeRow {
  readonly slug?: string;
}

/** The space's rows as the plan leaves them: folders from its model, documents where they are filed. */
async function rowsAfter(db: Db, workspaceId: string, model: FolderModel, filed: Filed): Promise<Named[]> {
  const docs = await db.query<{ id: string; name: string; slug: string; folder_id: string | null; place: number | null }>('select id, name, slug, folder_id, place from documents where workspace_id = $1 or id = any($2::text[])', [workspaceId, [...filed.keys()].map(idOf)]);
  return [
    ...model.standing().map((f) => ({ key: folderKey(f.id), name: f.name, parent: f.parent, place: null })),
    ...docs.flatMap((d): Named[] => {
      const to = filed.get(documentKey(d.id));
      if (to && to.workspaceId !== workspaceId) return [];
      return [{ key: documentKey(d.id), name: d.name, slug: to?.slug ?? d.slug, parent: to ? to.parent : d.folder_id, place: null }];
    }),
  ];
}

/** Finds each ordering's folder and neighbour as the plan leaves them; refused when nothing beside the thing has that name. */
export async function planOrder(ctx: AppContext, orders: readonly Ordering[], modelOf: (ws: Ordering['workspace']) => Promise<FolderModel>, filed: Filed): Promise<PlacedOrdering[]> {
  const spaces = new Map<string, { rows: Named[]; model: FolderModel }>();
  const out: PlacedOrdering[] = [];
  for (const o of orders) {
    let space = spaces.get(o.workspace.id);
    if (!space) {
      const model = await modelOf(o.workspace);
      spaces.set(o.workspace.id, (space = { rows: await rowsAfter(ctx.db, o.workspace.id, model, filed), model }));
    }
    const me = space.rows.find((r) => r.key === o.thing);
    if (!me) throw badRequest(`${o.name} is not in ${o.workspace.slug} as the plan leaves it`);
    const beside = space.rows.filter((r) => r.parent === me.parent && r.key !== me.key && (!isFolder(r.key) || space.model.shows(idOf(r.key))));
    const want = o.before.trim().toLowerCase();
    const next = want === '' ? undefined : beside.find((r) => `x/${idOf(r.key)}`.toLowerCase() === want || r.slug === want || (isFolder(r.key) && r.name.toLowerCase() === want));
    if (want !== '' && !next) throw badRequest(`nothing beside ${o.name} is called ${o.before}: before takes the slug of a document or the name of a folder that sits beside it, or an empty text for last`);
    out.push({ ...o, parent: me.parent, next: next?.key ?? null });
  }
  return out;
}

/** Writes the orders, one space at a time; `real` gives the row id of a folder the plan made. */
export async function writeOrder(ctx: AppContext, orders: readonly PlacedOrdering[], real: (id: string) => string): Promise<void> {
  const key = (k: TreeKey): TreeKey => (isFolder(k) ? folderKey(real(idOf(k))) : k);
  for (const o of orders) {
    await ctx.db.transaction(async (tx) => {
      await lockTree(tx, o.workspace.id);
      await place(tx, o.workspace.id, key(o.thing), o.parent === null ? null : real(o.parent), o.next === null ? null : key(o.next));
    });
  }
}

/** One thing to put back where it was: its space, itself, and what came after it. */
export interface PutBack {
  readonly workspace: string;
  readonly thing: TreeKey;
  readonly before: string;
}

/** Where each moved thing sat, for the plan that undoes this one. A thing only filed is put back in order when its old neighbours had one. */
export async function placesBefore(ctx: AppContext, moved: readonly { readonly workspace: Ordering['workspace']; readonly thing: TreeKey; readonly ordered: boolean }[], dropped: ReadonlySet<TreeKey>): Promise<PutBack[]> {
  const out: PutBack[] = [];
  const wanted = new Map(moved.map((m) => [m.thing, m]));
  for (const ws of new Map(moved.map((m) => [m.workspace.id, m.workspace])).values()) {
    const rows = await treeRows(ctx.db, ws.id);
    const parents = new Set(rows.filter((r) => wanted.has(r.key)).map((r) => r.parent));
    for (const parent of parents) {
      const beside = siblings(rows, parent);
      const kept = beside.some((r) => r.place !== null) || beside.some((r) => wanted.get(r.key)?.ordered);
      if (!kept) continue;
      for (let i = beside.length - 1; i >= 0; i--) {
        const r = beside[i]!;
        if (!wanted.has(r.key) || dropped.has(r.key)) continue;
        const next = beside.slice(i + 1).find((n) => !dropped.has(n.key));
        out.push({ workspace: ws.slug, thing: r.key, before: next ? `x/${idOf(next.key)}` : '' });
      }
    }
  }
  return out;
}
