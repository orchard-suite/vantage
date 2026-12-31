/**
 * A space's tree (VAN-3046): its folders and documents, nested to any
 * depth, in the order people give them. A folder and a document beside each
 * other share one order. One with no place yet sorts after the placed ones,
 * folders first, by name. Pure, so a page in the browser orders the same way.
 */
export type TreeKey = `folder:${string}` | `document:${string}`;

/** A folder or a document, as its row says where it sits. */
export interface TreeRow {
  readonly key: TreeKey;
  readonly name: string;
  /** The folder it sits in, by id; null at the top. */
  readonly parent: string | null;
  readonly place: number | null;
}

export type TreeNode<R extends TreeRow = TreeRow> = R & { readonly children?: readonly TreeNode<R>[] };

export const folderKey = (id: string): TreeKey => `folder:${id}`;
export const documentKey = (id: string): TreeKey => `document:${id}`;
export const isFolder = (key: TreeKey): boolean => key.startsWith('folder:');
export const idOf = (key: TreeKey): string => key.slice(key.indexOf(':') + 1);

/** The one order of things beside each other. */
export function inOrder(a: TreeRow, b: TreeRow): number {
  const placed = (a.place ?? Number.MAX_SAFE_INTEGER) - (b.place ?? Number.MAX_SAFE_INTEGER);
  return placed || Number(isFolder(b.key)) - Number(isFolder(a.key)) || a.name.localeCompare(b.name) || a.key.localeCompare(b.key);
}

/** What sits in a folder, or at the top for null, in order. */
export function siblings<R extends TreeRow>(rows: readonly R[], parent: string | null): R[] {
  return rows.filter((r) => r.parent === parent).sort(inOrder);
}

/** The rows as one tree. A row whose folder is not among them is left out: its reader may not see that folder. */
export function treeOf<R extends TreeRow>(rows: readonly R[]): TreeNode<R>[] {
  const inside = new Map<string | null, R[]>();
  for (const r of rows) inside.set(r.parent, [...(inside.get(r.parent) ?? []), r]);
  const at = (parent: string | null): TreeNode<R>[] => (inside.get(parent) ?? []).sort(inOrder).map((r) => (isFolder(r.key) ? { ...r, children: at(idOf(r.key)) } : r));
  return at(null);
}

/** Every row of a tree as one list, from the top down, each folder followed by what it holds. */
export function readDown<R extends TreeRow>(nodes: readonly TreeNode<R>[]): TreeNode<R>[] {
  return nodes.flatMap((n) => [n, ...readDown<R>(n.children ?? [])]);
}

/** The order of a folder's things once `thing` goes just before `before`, or last for null. */
export function orderWith(rows: readonly TreeRow[], thing: TreeKey, parent: string | null, before: TreeKey | null): TreeKey[] {
  const keys = siblings(rows, parent).map((r) => r.key).filter((k) => k !== thing);
  const at = before === null ? -1 : keys.indexOf(before);
  keys.splice(at < 0 ? keys.length : at, 0, thing);
  return keys;
}
