/**
 * A mapping in the hub's terms. A mapping file names a kind as a person
 * would: its address, its slug in the import's own space, or a code that
 * was once its prefix. Read once here, every kind it names is its address,
 * so what places a ticket compares one form. `written` keeps the name the
 * file used, for a change to the file's own text.
 */
import type { Db } from '../db/db.ts';
import { kindNamed } from './kinds.ts';
import type { Mapping } from './import-map.ts';

export interface KindTerms {
  readonly mapping: Mapping;
  /** Each kind's address to the name the file gave it. */
  readonly written: ReadonlyMap<string, string>;
}

/** `home` is the slug of the space the import writes, where a bare name is looked up first. A name no kind answers to stays as written. */
export async function inKindTerms(db: Db, orgId: string, m: Mapping, home: string | undefined): Promise<KindTerms> {
  const written = new Map<string, string>();
  const address = async (name: string): Promise<string> => {
    const at = (await kindNamed(db, orgId, name, home))?.address ?? name;
    if (!written.has(at)) written.set(at, name);
    return at;
  };
  const states: Record<string, Mapping['states'][string]> = {};
  for (const [name, map] of Object.entries(m.states)) states[await address(name)] = map;
  const kinds: Record<string, string> = {};
  for (const [type, name] of Object.entries(m.kinds)) kinds[type] = await address(name);
  const staleDays: Record<string, number> = {};
  for (const [name, days] of Object.entries(m.stale_days)) staleDays[await address(name)] = days;
  return { mapping: { ...m, states, kinds, stale_days: staleDays }, written };
}
