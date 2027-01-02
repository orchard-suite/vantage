/**
 * An epic holds work and sits under nothing (VAN-3211). A piece of work
 * filed under a part of an epic would turn that part into an epic inside
 * an epic, so the write is refused, with both ways to fix it. A small task
 * under a part is a step of it and is fine, and so are goals, which nest.
 *
 * It reads each item as the write leaves it, so every way to set a parent
 * (a new item, an edit, a link, a proposal, a criterion made a part, a
 * copy) meets the one rule. What a tracker mirrors or an import brings
 * stands as its source has it, and work nested before the rule stays as it
 * is until its parent or its type changes.
 */
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { kindById, rootOf, type KindDef } from './kinds.ts';
import type { ItemLink, ItemState } from './state.ts';

/** One item of a write, as it stood before and after. */
interface Written {
  readonly before: ItemState | undefined;
  readonly after: ItemState;
}

/** How far up a chain is read. */
const DEPTH = 12;

type Labels = Readonly<Record<string, unknown>>;

/** The shipped kinds people plan and build work in. A goal, a plan, a person's own task, a request, and what the hub raises are none of these. */
const WORK: ReadonlySet<string | null | undefined> = new Set(['roadmap-item', 'work-item']);

/** A type people give a small step of other work: task, sub-task, and a tracker's own words for one. */
const SMALL = /task/i;

/** Whether an item is work in its own right, never a step of other work. A kind that names no types cannot say which it is, so its items nest freely. */
const isPiece = (def: Pick<KindDef, 'base' | 'root' | 'labels'>, labels: Labels): boolean =>
  WORK.has(rootOf(def)) && def.labels.some((l) => l.name === 'type') && !SMALL.test(String(labels['type'] ?? ''));

const parentOf = (links: readonly ItemLink[]): string | undefined => links.find((l) => l.rel === 'part-of')?.target;

const named = (i: { readonly key: string; readonly title: string }): string => `${i.key} (${i.title})`;

/** Why an item may not sit under this parent, with the fix, or nothing when it may. `id` is the item's own, when it stands already. */
export async function nestedUnder(tx: Db, def: Pick<KindDef, 'base' | 'root' | 'labels'>, labels: Labels, parentId: string, id?: string): Promise<string | undefined> {
  if (!WORK.has(rootOf(def))) return undefined;
  // The parent, then each item above it: the last piece of work in the chain is the epic.
  const chain = await tx.query<{ key: string; title: string; root: string | null }>(
    `with recursive up (id, depth) as (select $1::text, 0 union select i.parent_id, up.depth + 1 from up join items i on i.id = up.id where i.parent_id is not null and up.depth < ${DEPTH})
     select i.key, i.title, k.root from up join items i on i.id = up.id join item_kinds k on k.id = i.kind_id order by up.depth`,
    [parentId],
  );
  const end = chain.findIndex((c) => !WORK.has(c.root));
  const above = end < 0 ? chain : chain.slice(0, end);
  const parent = above[0];
  if (!parent) return undefined;
  const epic = above.at(-1)!;
  if (above.length > 1 && isPiece(def, labels))
    return `${named(parent)} is a part of ${named(epic)}, and an epic never sits inside another (VAN-3211), so it takes only small tasks. File this under ${epic.key} instead (parent: ${epic.key}), with a waits-on link where one must come first; or take ${parent.key} out of its epic first, so it is an epic of its own; or, where this is a small step of ${parent.key}, give it type task`;
  if (!id) return undefined;
  const parts = await tx.query<{ key: string; kind_id: string; labels: Labels }>("select key, kind_id, labels from items where parent_id = $1 and class <> 'parked' order by number", [id]);
  for (const c of parts) {
    const kind = await kindById(tx, c.kind_id);
    if (kind && isPiece(kind.definition, c.labels)) return `it holds work of its own (${c.key}), so it is an epic, and an epic never sits inside another (VAN-3211). Leave it at the top, and link ${named(parent)} waits-on it where ${parent.key} needs it; or move its parts under ${parent.key} first`;
  }
  return undefined;
}

/** Refuses a write that leaves an epic inside an epic. Call inside the write's transaction, once its events are in. */
export async function refuseNested(tx: Db, p: Principal, events: readonly Written[]): Promise<void> {
  if (p.mirror || p.importing) return;
  const last = new Map<string, Written>();
  for (const e of events) last.set(e.after.id, { before: last.has(e.after.id) ? last.get(e.after.id)!.before : e.before, after: e.after });
  for (const { before, after } of last.values()) {
    const parentId = parentOf(after.links);
    if (!parentId || (before && parentOf(before.links) === parentId && before.labels['type'] === after.labels['type'])) continue;
    const kind = await kindById(tx, after.kindId);
    const why = kind && (await nestedUnder(tx, kind.definition, after.labels, parentId, after.id));
    if (why) throw badRequest(`${named(after)} cannot be part of that: ${why}`);
  }
}
