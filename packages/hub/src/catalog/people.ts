/**
 * Each person's load as the catalog's `vantage_person` (VAN-3088): one
 * entity per person who owns open work, keyed by the organization and
 * their email, with the numbers their own work shows them. The estate's catalog
 * links it to its own person by email and opens it only to that person and
 * their manager.
 */
import type { Db } from '../db/db.ts';
import { loadsOf } from '../people/load.ts';
import { PREFIX } from './kinds.ts';
import type { Entity } from './inventory.ts';

const round = (n: number): number => Math.round(n * 10) / 10;

/** The `vantage_person` entities of one organization, in a stable order. */
export async function peopleOf(db: Db, orgId: string, now = new Date()): Promise<Entity[]> {
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  return (await loadsOf(db, orgId, now))
    .filter((l) => l.email)
    .map((l) => {
      const email = l.email!.toLowerCase();
      return {
        blueprint: `${PREFIX}person`,
        key: `${org}/${email}`,
        title: l.name,
        fields: { email, open: l.open, mirrored: l.mirrored, per_week: round(l.perWeek), ...(l.weeks === null ? {} : { weeks_of_work: round(l.weeks) }), over: l.over, window_weeks: round(l.window) },
        relations: {},
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key));
}
