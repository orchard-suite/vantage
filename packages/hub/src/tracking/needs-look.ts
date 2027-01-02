/**
 * Whether a request needs a look (VAN-3163 point 3): it was filed with no
 * type, as mail is, it has one now, and a label its type asks is still
 * blank. Whoever filled it left blank what the words did not say, so a
 * person reads it and fills the rest. It is worked out from the labels
 * each time it is read: nothing stores it, and the last blank filled ends
 * it. A request filed with its type never has it: whoever filled that form
 * saw each thing it asks, and left one out on purpose.
 */
import type { Db } from '../db/db.ts';
import { labelTitle } from './label-guide.ts';
import type { Blank } from './look-shape.ts';
import { typeNamed } from './request-types.ts';
import type { KindDef } from './kinds.ts';

/** The item (aliased `i`) was filed with no type: what it is came after, from its words. */
const FILED_BARE = "exists (select 1 from item_events ce where ce.item_id = i.id and ce.type = 'created' and coalesce(ce.data -> 'labels' ->> 'type', '') = '')";

/** The open request (aliased `i`, its kind `k`) needs a look. */
export const NEEDS_LOOK = `(k.root = 'request' and i.class not in ('done', 'parked') and exists (select 1 from jsonb_array_elements(k.definition -> 'types') ty cross join jsonb_array_elements_text(ty -> 'asks') ak(name) where ty ->> 'name' = i.labels ->> 'type' and coalesce(i.labels ->> ak.name, '') = '') and ${FILED_BARE})`;

/** What is still blank on each of these requests that needs a look, in the order its form asks it. One that needs none is left out. */
export async function looksOf(db: Db, ids: readonly string[]): Promise<Map<string, readonly Blank[]>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ id: string; labels: Record<string, unknown>; types: NonNullable<KindDef['types']>; names: KindDef['labels'] }>(
    `select i.id, i.labels, k.definition -> 'types' as types, k.definition -> 'labels' as names from items i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and ${NEEDS_LOOK}`,
    [[...ids]],
  );
  return new Map(
    rows.map((r): [string, readonly Blank[]] => [
      r.id,
      (typeNamed(r, r.labels['type'])?.asks ?? []).filter((n) => (r.labels[n] ?? '') === '').map((name) => ({ name, title: labelTitle(r.names.find((l) => l.name === name) ?? { name }) })),
    ]),
  );
}

/** Whether an item was filed with no type, so a value its words do not say may stay blank. */
export async function filedBare(db: Db, itemId: string): Promise<boolean> {
  return (await db.query(`select 1 from item_rows i where i.id = $1 and ${FILED_BARE}`, [itemId])).length > 0;
}
