/**
 * Folders as a reorganization moves them (VAN-3045, VAN-3110). A plan files
 * documents into folders, renames and moves folders, and drops empty ones,
 * all without changing any address. The plan is laid out on a model of the
 * workspace's folders first, so a dry run answers exactly what applying it
 * would do: folders move first, then each document lands in the folder its
 * path names after those moves, made when missing.
 *
 * A folder is named by its names from the top, split by `/`
 * (`NetSuite / KB`); an empty path is the top of the workspace. A folder
 * restricted away from the caller is not there for them (VAN-2012).
 */
import type { Db } from '../db/db.ts';
import type { Reader } from '../access/narrowing.ts';
import { audit } from '../audit.ts';
import { HttpError, badRequest, notFound } from '../http.ts';
import { FOLDER_SEP, folderIn, folderPaths, foldersOf, folderTree, type FolderActor, type FolderRow } from './folders.ts';

/** The most characters a folder's name holds. */
export const FOLDER_NAME_MAX = 80;

/** A folder path's names, from the top down; empty for the top. */
export function folderNames(path: string): string[] {
  const names = path.split('/').map((s) => s.trim()).filter(Boolean);
  for (const n of names) if (n.length > FOLDER_NAME_MAX) throw badRequest(`a folder's name holds at most ${FOLDER_NAME_MAX} characters: ${n.slice(0, 40)}...`);
  return names;
}

/** A folder path as a person reads it, or `the top` for none. */
export const folderLabel = (names: readonly string[]): string => (names.length ? names.join(FOLDER_SEP) : 'the top');

/** The folders of a workspace kept from a reader: restricted away from them, or inside one that is. */
export async function hiddenFolders(db: Db, p: Reader, workspaceId: string, rows?: readonly FolderRow[]): Promise<Set<string>> {
  const roots = await db.query<{ id: string }>("select f.id from folders f where f.workspace_id = $1 and restricted_from('folder', f.id, $2, $3::text[])", [workspaceId, p.userId, [...p.teamIds]]);
  if (!roots.length) return new Set();
  const all = rows ?? (await foldersOf(db, workspaceId));
  const out = new Set<string>();
  for (const r of roots) for (const id of folderTree(all, r.id)) out.add(id);
  return out;
}

interface ModelFolder {
  readonly id: string;
  name: string;
  parent: string | null;
  /** The page template its pages take. */
  template: string | null;
  /** Made by the plan; it has no row yet. */
  readonly fresh: boolean;
  dropped: boolean;
}

const key = (parent: string | null, name: string): string => `${parent ?? ''}\n${name.toLowerCase()}`;

/** One workspace's folders as a plan leaves them, built step by step before anything is written. */
export class FolderModel {
  private readonly folders = new Map<string, ModelFolder>();
  private readonly held = new Map<string, number>();
  private readonly before: ReadonlyMap<string, string[]>;
  private made = 0;

  private constructor(
    readonly workspaceId: string,
    readonly workspaceSlug: string,
    rows: readonly FolderRow[],
    private readonly hidden: ReadonlySet<string>,
    held: ReadonlyMap<string, number>,
  ) {
    for (const r of rows) this.folders.set(r.id, { id: r.id, name: r.name, parent: r.parent_id, template: r.template, fresh: false, dropped: false });
    for (const [id, n] of held) this.held.set(id, n);
    this.before = folderPaths(rows);
  }

  static async load(db: Db, p: Reader, ws: { readonly id: string; readonly slug: string }): Promise<FolderModel> {
    const workspaceId = ws.id;
    const rows = await foldersOf(db, workspaceId);
    const counts = await db.query<{ id: string; n: number }>('select folder_id as id, count(*)::int as n from documents where workspace_id = $1 and folder_id is not null group by folder_id', [workspaceId]);
    return new FolderModel(workspaceId, ws.slug, rows, await hiddenFolders(db, p, workspaceId, rows), new Map(counts.map((c) => [c.id, c.n])));
  }

  private live(): ModelFolder[] {
    return [...this.folders.values()].filter((f) => !f.dropped);
  }

  private child(parent: string | null, name: string): ModelFolder | undefined {
    const k = key(parent, name);
    return this.live().find((f) => key(f.parent, f.name) === k);
  }

  /** A folder's names from the top, as the plan leaves it. */
  namesOf(id: string | null): string[] {
    const out: string[] = [];
    for (let at = id, seen = 0; at !== null && seen < 64; seen++) {
      const f = this.folders.get(at);
      if (!f) break;
      out.unshift(f.name);
      at = f.parent;
    }
    return out;
  }

  /** A folder's names from the top as they stood before the plan; empty for the top or one the plan made. */
  namesBefore(id: string | null): string[] {
    return id === null ? [] : (this.before.get(id) ?? []);
  }

  /** The folder a reference names now: its path, or `x/<id>`; refused when there is none the caller may see. */
  locate(ref: string): string {
    const id = ref.startsWith('x/') ? ref.slice(2) : this.find(folderNames(ref));
    const f = id ? this.folders.get(id) : undefined;
    if (!f || f.dropped || this.hidden.has(f.id)) throw notFound(`folder ${ref}`);
    return f.id;
  }

  /** Makes an empty folder at a path, and any missing on the way. Answers its id. */
  make(names: readonly string[]): string {
    if (!names.length) throw badRequest('name the folder to make: its path, with its own name last');
    if (this.find(names) !== undefined) throw badRequest(`folder ${folderLabel(names)} is already there`);
    return this.ensure(names)!;
  }

  /** The folder a path names now, as the caller may see it; undefined when there is none. */
  find(names: readonly string[]): string | null | undefined {
    let at: string | null = null;
    for (const n of names) {
      const f = this.child(at, n);
      if (!f || this.hidden.has(f.id)) return undefined;
      at = f.id;
    }
    return at;
  }

  /** The folder a path names, each missing one made in the model. */
  private ensure(names: readonly string[]): string | null {
    let at: string | null = null;
    for (const n of names) {
      const f = this.child(at, n);
      if (f && this.hidden.has(f.id)) throw new HttpError(409, `${folderLabel(names)} is taken; pick another name`);
      if (f) {
        at = f.id;
        continue;
      }
      const id = `new:${++this.made}`;
      this.folders.set(id, { id, name: n, parent: at, template: null, fresh: true, dropped: false });
      at = id;
    }
    return at;
  }

  /** The folders as the plan leaves them, for a caller that orders what sits beside each other. */
  standing(): { readonly id: string; readonly name: string; readonly parent: string | null }[] {
    return this.live().map((f) => ({ id: f.id, name: f.name, parent: f.parent }));
  }

  private inside(id: string): Set<string> {
    const rows = this.live().map((f) => ({ id: f.id, name: f.name, parent_id: f.parent, slug: null, place: null, template: f.template }));
    return folderTree(rows, id);
  }

  /** Renames and moves a folder, and every folder and document inside it, to a new path. Answers its id. */
  move(id: string, to: readonly string[]): string {
    const from = this.namesOf(id);
    if (!to.length) throw badRequest('name where the folder goes: its new path, with its own name last');
    const name = to[to.length - 1]!;
    const parentNames = to.slice(0, -1);
    const there = this.find(parentNames);
    if (there !== undefined && there !== null && this.inside(id).has(there)) throw badRequest(`${folderLabel(from)} cannot go inside itself`);
    // A folder named on the way that is not there yet is made; one inside the moving folder would be made inside it, so refuse that too.
    const parent = this.ensure(parentNames);
    if (parent !== null && this.inside(id).has(parent)) throw badRequest(`${folderLabel(from)} cannot go inside itself`);
    const f = this.folders.get(id)!;
    if (f.parent === parent && f.name === name) throw badRequest(`folder ${folderLabel(from)} is already there`);
    const taken = this.child(parent, name);
    if (taken && taken.id !== id) throw new HttpError(409, `${folderLabel(to)} is taken; pick another name`);
    f.parent = parent;
    f.name = name;
    return id;
  }

  /** Gives a folder a page template, or takes its own away. Answers the one it had. */
  setTemplate(id: string, ref: string | null): string | null {
    const f = this.folders.get(id)!;
    const was = f.template;
    f.template = ref;
    return was;
  }

  templateOf(id: string): string | null {
    return this.folders.get(id)?.template ?? null;
  }

  /** Removes an empty folder: one that holds no document and no folder, as the plan leaves it. */
  drop(id: string): string {
    const names = this.namesOf(id);
    if ((this.held.get(id) ?? 0) > 0 || this.live().some((f) => f.parent === id)) throw badRequest(`folder ${folderLabel(names)} is not empty; move what it holds first`);
    this.folders.get(id)!.dropped = true;
    return id;
  }

  /** Files a document from one folder into the folder a path names, made when missing. Answers the folder's id, or null for the top. */
  file(from: string | null, to: readonly string[]): string | null {
    const at = this.ensure(to);
    if (from !== null) this.held.set(from, (this.held.get(from) ?? 1) - 1);
    if (at !== null) this.held.set(at, (this.held.get(at) ?? 0) + 1);
    return at;
  }

  /** The folders the plan makes that it leaves standing, each inside one before the one it sits in. */
  freshIds(): string[] {
    const fresh = [...this.folders.values()].filter((f) => f.fresh && !f.dropped);
    const depth = (f: ModelFolder): number => this.namesOf(f.id).length;
    return fresh.sort((x, y) => depth(y) - depth(x)).map((f) => f.id);
  }

  /** Whether the document's folder, by id, is one the caller may see. */
  shows(id: string | null): boolean {
    return id === null || !this.hidden.has(id);
  }

  /**
   * Writes the model in one transaction, in an order the rule that a name
   * is unique beside its siblings allows at every step: each moved folder
   * steps aside to the top under a name nothing else holds, each dropped
   * folder goes, each new folder is made, parents first, and each moved
   * folder takes its place. Answers the row id of each new folder, by its
   * model id, so a document filed into one finds it.
   */
  async write(tx: Db, actor: FolderActor, log: Parameters<typeof folderIn>[1]): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
    const real = (id: string | null): string | null => (id === null ? null : (ids.get(id) ?? id));
    const rows = new Map((await foldersOf(tx, this.workspaceId)).map((r) => [r.id, r]));
    const kept = [...this.folders.values()].filter((f) => !f.fresh);
    const moved = kept.filter((f) => !f.dropped && rows.has(f.id) && (rows.get(f.id)!.name !== f.name || rows.get(f.id)!.parent_id !== f.parent));
    for (const f of moved) await tx.query('update folders set name = id, parent_id = null where workspace_id = $1 and id = $2', [this.workspaceId, f.id]);
    for (const f of kept.filter((x) => x.dropped)) await tx.query('delete from folders where workspace_id = $1 and id = $2', [this.workspaceId, f.id]);
    const fresh = [...this.folders.values()].filter((f) => f.fresh && !f.dropped);
    for (let left = fresh; left.length; ) {
      const ready = left.filter((f) => f.parent === null || !f.parent.startsWith('new:') || ids.has(f.parent));
      if (!ready.length) throw new Error('folder plan: a new folder waits on a parent that is never made');
      for (const f of ready) ids.set(f.id, await folderIn(tx, log, actor, this.workspaceId, real(f.parent), f.name));
      left = left.filter((f) => !ready.includes(f));
    }
    for (const f of moved) await tx.query('update folders set name = $3, parent_id = $4, place = case when $5 then place end where workspace_id = $1 and id = $2', [this.workspaceId, f.id, f.name, real(f.parent), rows.get(f.id)!.parent_id === f.parent]);
    for (const f of [...this.folders.values()].filter((x) => !x.dropped && (x.fresh || rows.has(x.id)))) {
      const was = rows.get(f.id)?.template ?? null;
      if (was === f.template) continue;
      await tx.query('update folders set template = $3 where workspace_id = $1 and id = $2', [this.workspaceId, real(f.id), f.template]);
      await audit(tx, log, { orgId: actor.orgId, who: actor.who, what: 'folder.template', surface: actor.surface, target: `workspace:${this.workspaceId}`, details: { folderId: real(f.id), template: f.template, was } });
    }
    return ids;
  }
}
