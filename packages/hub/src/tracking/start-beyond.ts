/**
 * What the start order (start-order.ts) reads of the database beside the
 * open work its caller holds: which items started, and the open work
 * elsewhere that some of its waits name, followed to the end. An epic that
 * waits on another program's item is judged by where that item stands.
 */
import type { Db } from '../db/db.ts';
import { GO_OPEN, goesHolding, NOT_BUILDERS } from './go.ts';
import type { OrderPart } from './start-order.ts';

const OPEN = "('not-started', 'in-progress')";
/** SQL: the go of the item aliased `g` carries its work: open, and nobody paused it. */
const CARRIES = `${GO_OPEN} and not coalesce((g.go ->> 'paused')::boolean, false)`;

/** Every item of the organization a person started, by id: it, and each part under it, starts by itself when it can. */
export async function going(db: Db, orgId: string): Promise<ReadonlySet<string>> {
  return new Set((await db.query<{ id: string }>(`select g.id from items g where g.org_id = $1 and ${CARRIES}`, [orgId])).map((r) => r.id));
}

/** Whether a go carries an item: its own, or that of one above it in hand. */
export const goingAt = (gos: ReadonlySet<string>, byId: ReadonlyMap<string, { readonly parent_id: string | null }>) => (id: string): boolean => {
  const seen = new Set<string>();
  for (let at: string | null | undefined = id; at && !seen.has(at); at = byId.get(at)?.parent_id) {
    if (gos.has(at)) return true;
    seen.add(at);
  }
  return false;
};

/**
 * SQL: someone started the item aliased `i`: a person or a builder holds
 * it, or a go carries it, its own or that of one above it. One with parts
 * counts as started once any of its work did.
 */
export const STARTED = `(jsonb_array_length(i.holders) > 0 or coalesce(i.claim_until > now(), false) or exists ${goesHolding('i.id')}
  or (i.class = 'in-progress' and exists (select 1 from items c where c.parent_id = i.id)))`;

/** The open work some waits name, and what it waits on in turn, for waits no part in hand answers. What no builder takes (a person's task, a request) is nobody's to start, so it is left out. */
export async function beyond(db: Db, orgId: string, names: readonly string[]): Promise<readonly OrderPart[]> {
  if (!names.length) return [];
  return db.query<OrderPart>(
    `with recursive far(id) as (
       select i.id from items i where i.org_id = $1 and i.key = any($2::text[]) and i.class in ${OPEN}
       union select t.id from far join item_links l on l.item_id = far.id and l.rel = 'waits-on' join items t on t.id = l.target and t.class in ${OPEN})
     select i.key, ${STARTED} as moving, false as free,
            array(select w.key from item_links l join items w on w.id = l.target where l.item_id = i.id and l.rel = 'waits-on' and w.class in ${OPEN}) as waits
       from items i join item_kinds k on k.id = i.kind_id where i.id in (select id from far) and coalesce(k.root, '') <> all($3::text[])`,
    [orgId, [...new Set(names)].sort(), [...NOT_BUILDERS]],
  );
}

/** Which of these items someone started by now. */
export async function startedOf(db: Db, orgId: string, keys: readonly string[]): Promise<ReadonlySet<string>> {
  if (!keys.length) return new Set();
  return new Set((await db.query<{ key: string }>(`select i.key from items i where i.org_id = $1 and i.key = any($2::text[]) and (i.class not in ${OPEN} or ${STARTED})`, [orgId, [...new Set(keys)].sort()])).map((r) => r.key));
}

/** The waits of some parts that no part and no parent in hand answers. */
export function unknownWaits(parts: readonly OrderPart[], under: ReadonlyMap<string, readonly string[]>, more: readonly string[] = []): readonly string[] {
  const held = new Set(parts.map((p) => p.key));
  return [...new Set([...more, ...parts.flatMap((p) => p.waits)])].filter((k) => !held.has(k) && !under.has(k));
}
