/**
 * Git identities from the catalog (VAN-3098). A person's catalog entry may
 * list the emails they commit as beside the addresses they are known by;
 * each such email becomes an address of whoever holds one of the entry's
 * addresses, so a commit by it counts for them. An email someone else
 * already holds stays theirs, and an entry no person holds yet teaches
 * nothing until one does: the next fill learns it.
 */
import type { ObservedModel } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { addressesIn, peopleByAddress } from '../auth/people.ts';
import type { CatalogSetting } from './setting.ts';

/** An entry's addresses and the git identities it lists, from the fields the setting names. */
export interface EntryIdentities {
  readonly addresses: readonly string[];
  readonly gits: readonly string[];
}

const listOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? v.split(',') : []);

/** Every present entry that lists both an address and a git identity. */
export function gitIdentitiesIn(model: ObservedModel, setting: Pick<CatalogSetting, 'addresses' | 'gitIdentities'>): EntryIdentities[] {
  return Object.values(model.entities).flatMap((e) => {
    if (e.missingSince !== undefined) return [];
    const addresses = addressesIn(setting.addresses.flatMap((f) => listOf(e.facts[f])));
    const gits = addressesIn(setting.gitIdentities.flatMap((f) => listOf(e.facts[f]))).filter((g) => !addresses.includes(g));
    return addresses.length && gits.length ? [{ addresses, gits }] : [];
  });
}

/** Teaches the people the catalog's entries name the git identities they list; answers how many addresses were new. */
export async function learnGitIdentities(db: Db, orgId: string, model: ObservedModel, setting: Pick<CatalogSetting, 'addresses' | 'gitIdentities'>): Promise<number> {
  const entries = gitIdentitiesIn(model, setting);
  if (!entries.length) return 0;
  const holders = await peopleByAddress(db, orgId, entries.flatMap((e) => e.addresses));
  const rows = entries.flatMap((e) => {
    const user = e.addresses.map((a) => holders.get(a)).find((u) => u !== undefined);
    return user ? e.gits.map((address) => ({ address, user })) : [];
  });
  if (!rows.length) return 0;
  const made = await db.query<{ address: string }>(
    `insert into person_addresses (org_id, address, user_id, source)
     select $1, r.address, r.user, 'catalog' from jsonb_to_recordset($2::jsonb) as r(address text, "user" text)
     on conflict do nothing returning address`,
    [orgId, JSON.stringify(rows)],
  );
  return made.length;
}
