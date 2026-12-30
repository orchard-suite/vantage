/** Who holds each role a kind declares, for the gate (`gate.ts`) to judge a move by. */
import type { Db } from '../db/db.ts';
import { normalAddress } from '../auth/address.ts';
import { peopleByAddress } from '../auth/people.ts';
import type { KindDef } from './kinds.ts';

/** The people and teams each role the kind declares resolves to. */
export type Members = ReadonlyMap<string, { readonly users: ReadonlySet<string>; readonly teams: ReadonlySet<string> }>;

/** Resolves the roles a kind declares to the people (by email) and teams (by slug) the organization has. */
export async function membersOf(db: Db, orgId: string, def: KindDef): Promise<Members> {
  const out = new Map<string, { users: Set<string>; teams: Set<string> }>();
  const emails = [...new Set(Object.values(def.roles).flat().filter((w) => !w.startsWith('team:')).map((w) => w.toLowerCase()))];
  const slugs = [...new Set(Object.values(def.roles).flat().filter((w) => w.startsWith('team:')).map((w) => w.slice(5)))];
  const people = await peopleByAddress(db, orgId, emails);
  const teams = slugs.length ? await db.query<{ id: string; slug: string }>('select id, slug from teams where org_id = $1 and slug = any($2::text[])', [orgId, slugs]) : [];
  for (const [role, who] of Object.entries(def.roles)) {
    const m = { users: new Set<string>(), teams: new Set<string>() };
    for (const w of who) {
      if (w.startsWith('team:')) teams.filter((t) => t.slug === w.slice(5)).forEach((t) => m.teams.add(t.id));
      else {
        const id = people.get(normalAddress(w) ?? '');
        if (id) m.users.add(id);
      }
    }
    out.set(role, m);
  }
  return out;
}
