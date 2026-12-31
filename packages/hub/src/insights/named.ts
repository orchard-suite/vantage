/**
 * The hub writes an insight's title for a person new to the program
 * (VAN-3150): every item or record its detector names by key is named by
 * its own title, in quotes, which a newcomer can read. A key the hub
 * cannot find stays as it is.
 */
import type { Db } from '../db/db.ts';
import { resolveRecords } from '../identity/records.ts';
import { TITLE_MAX } from '../tracking/state.ts';
import { keysIn } from '../writing/title.ts';

export interface Named {
  readonly title: string;
}

/** The title of each item and record named by these keys that the hub holds. A key one held before it moved or was folded names it still. */
export async function titlesOf(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, Named>> {
  if (!keys.length) return new Map();
  const rows = await db.query<{ key: string; title: string }>(
    `select i.key, i.title from items i where i.org_id = $1 and i.key = any($2::text[])
     union all
     select g.prefix || '-' || lpad(d.number::text, 4, '0') as key, d.title from decisions d join decision_registries g on g.id = d.registry_id
      where d.org_id = $1 and g.prefix || '-' || lpad(d.number::text, 4, '0') = any($2::text[])`,
    [orgId, keys],
  );
  const names = new Map(rows.map((r) => [r.key, { title: r.title }]));
  const old = keys.filter((k) => !names.has(k));
  if (!old.length) return names;
  const [items, records] = await Promise.all([
    db.query<{ key: string; title: string }>('select k.key, i.title from item_keys k join items i on i.id = k.item_id where k.org_id = $1 and k.key = any($2::text[])', [orgId, old]),
    resolveRecords(db, orgId, old),
  ]);
  for (const r of items) names.set(r.key, { title: r.title });
  for (const [k, r] of records) names.set(k, { title: r.row.title });
  return names;
}

const KEY = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;

/** The longest title a finding carries: a sentence, and room for the whole name of the thing it is about. A detector names one thing where one is enough, since a name cut short tells a reader nothing. */
export const FINDING_TITLE_MAX = TITLE_MAX;
/** The least of a name a title keeps, so the reader still knows the thing. */
const NAME_MIN = 24;

/** A name cut at a word to fit, with a mark where it was cut. */
function cut(name: string, room: number): string {
  if (name.length <= room) return name;
  const head = name.slice(0, room - 1);
  return `${head.slice(0, head.lastIndexOf(' ') > NAME_MIN / 2 ? head.lastIndexOf(' ') : head.length).replace(/[\s,;:.]+$/, '')}…`;
}

/** A title with each key it holds replaced by that thing's own title, in quotes. Where the names do not all fit, the longest are cut, at a word, until they do: a name is never left out, so two findings never read the same. */
export async function namedTitle(db: Db, orgId: string, title: string): Promise<string> {
  const keys = keysIn(title);
  if (!keys.length) return title;
  const names = await titlesOf(db, orgId, keys);
  const held = [...title.matchAll(KEY)].map((m) => m[0]).filter((k) => names.has(k));
  const words = title.length - held.reduce((n, k) => n + k.length, 0) + 2 * held.length;
  let room = Math.max(...held.map((k) => names.get(k)!.title.length), NAME_MIN);
  while (room > NAME_MIN && words + held.reduce((n, k) => n + Math.min(names.get(k)!.title.length, room), 0) > FINDING_TITLE_MAX) room--;
  return title.replace(KEY, (k) => (names.has(k) ? `"${cut(names.get(k)!.title.replace(/"/g, "'"), room)}"` : k));
}
