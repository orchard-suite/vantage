/**
 * The one lookup from a key to its item (VAN-3144). A key is a code and a
 * number. An item answers to every key it ever held: the one it has now,
 * one under a code its space gave up, and one it held in a series it left.
 * Every lookup by key goes through here, so a key typed long ago still
 * finds its item.
 */
import type { Db } from '../db/db.ts';
import { byId } from '../load/loader.ts';

/** A key as a person types one: a code, a dash, a number. */
export const KEY_SHAPE = /^[A-Za-z][A-Za-z0-9]{1,11}-\d+$/;

/** The id of the item each key names, now or once; a key that names none is left out. Keys are read in upper case, and answer as given. */
export async function itemsByKey(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, string>> {
  const asked = new Map(keys.filter((k) => KEY_SHAPE.test(k.trim())).map((k) => [k.trim().toUpperCase(), k]));
  if (!asked.size) return new Map();
  const rows = await db.query<{ key: string; id: string }>('select key, item_id as id from item_keys where org_id = $1 and key = any($2::text[])', [orgId, [...asked.keys()]]);
  const out = new Map<string, string>();
  for (const r of rows) out.set(asked.get(r.key)!, r.id);
  return out;
}

/** The id of the item a key names, now or once. */
export async function itemByKey(db: Db, orgId: string, key: string): Promise<string | undefined> {
  return (await itemsByKey(db, orgId, [key])).get(key);
}

/** The id of the item a key names, read with the request's other keys in one statement (VAN-3123). A read's lookup: a write looks its key up in its own transaction. */
export async function itemByKeyRead(db: Db, orgId: string, key: string): Promise<string | undefined> {
  const k = key.trim().toUpperCase();
  if (!KEY_SHAPE.test(k)) return undefined;
  return byId(`item-key\n${orgId}`, k, ['item_keys'], (ks) => itemsByKey(db, orgId, ks));
}

/** Every code the organization's work carries or carried: a word shaped like a key names an item only under one of them. */
export async function codesOf(db: Db, orgId: string): Promise<Set<string>> {
  return new Set((await db.query<{ code: string }>('select code from key_codes where org_id = $1', [orgId])).map((r) => r.code));
}

/** Every key the item each of these keys names holds or held, by the key as given, in upper case; a key that names no item is left out. */
export async function heldKeys(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, string[]>> {
  const named = await itemsByKey(db, orgId, keys);
  if (!named.size) return new Map();
  const rows = await db.query<{ item_id: string; key: string }>('select item_id, key from item_keys where org_id = $1 and item_id = any($2::text[]) order by key', [orgId, [...new Set(named.values())]]);
  return new Map([...named].map(([key, id]) => [key, rows.filter((r) => r.item_id === id).map((r) => r.key)]));
}

/**
 * A search's words as a web search reads them. A search for one key looks
 * for every key its item held, so text that names the item by an old key
 * is found by its key now, and the other way round.
 */
export async function keySearch(db: Db, orgId: string, query: string): Promise<string> {
  const word = query.trim();
  if (!KEY_SHAPE.test(word)) return query;
  const held = (await heldKeys(db, orgId, [word])).get(word) ?? [];
  return held.length > 1 ? held.map((k) => `"${k}"`).join(' or ') : query;
}
