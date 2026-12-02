/**
 * Each person's manager, as the catalog relates them (VAN-3088, VAN-3094).
 * The scope setting's `people` names the catalog's kind for people and the
 * relation from a person to their manager; each catalog fill reads every
 * present person of that kind, matches both ends to people in the hub by
 * the addresses their entries list, and replaces the organization's rows
 * whole. A person the hub does not know yet is left out until they are.
 */
import type { ObservedModel } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { addressesIn, peopleByAddress } from '../auth/people.ts';

/** How the catalog names its people: their kind, and the relation to their manager. */
export interface PeopleSetting {
  readonly kind: string;
  readonly manager?: string | undefined;
}

/** The addresses an entity's fields list, by the fields the setting names. */
export function addressesOf(facts: Readonly<Record<string, unknown>>, fields: readonly string[]): string[] {
  return addressesIn(fields.flatMap((f) => {
    const v = facts[f];
    if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
    return typeof v === 'string' ? v.split(',') : [];
  }));
}

/** Each present person of the kind with a manager, as the addresses of both. */
export function managersInModel(model: ObservedModel, people: PeopleSetting, fields: readonly string[]): { person: string[]; manager: string[] }[] {
  if (!people.manager) return [];
  const present = new Map(Object.values(model.entities).filter((e) => e.missingSince === undefined && (e.type === people.kind || e.tags.includes(people.kind))).map((e) => [e.id, e]));
  return Object.values(model.relations).flatMap((r) => {
    if (r.missingSince !== undefined || r.label !== people.manager) return [];
    const from = present.get(r.from);
    const to = present.get(r.to);
    return from && to ? [{ person: addressesOf(from.facts, fields), manager: addressesOf(to.facts, fields) }] : [];
  });
}

/** Replaces the organization's managers with the pairs whose two ends the hub knows; answers how many it kept. */
export async function replaceManagers(db: Db, orgId: string, pairs: readonly { person: readonly string[]; manager: readonly string[] }[]): Promise<number> {
  const known = await peopleByAddress(db, orgId, pairs.flatMap((x) => [...x.person, ...x.manager]));
  const first = (as: readonly string[]): string | undefined => as.map((a) => known.get(a)).find((id) => id !== undefined);
  const rows = new Map<string, string>();
  for (const x of pairs) {
    const person = first(x.person);
    const manager = first(x.manager);
    if (person && manager && person !== manager) rows.set(person, manager);
  }
  await db.transaction(async (tx) => {
    await tx.query('delete from person_managers where org_id = $1', [orgId]);
    for (const [person, manager] of rows) await tx.query('insert into person_managers (org_id, user_id, manager_id) values ($1, $2, $3)', [orgId, person, manager]);
  });
  return rows.size;
}
