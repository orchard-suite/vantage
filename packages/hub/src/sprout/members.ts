/** Teams and people as an admin's text names them, and as they are kept: by id, so a rename or a new address keeps them. */
import { subjectOf } from '../auth/subjects.ts';
import type { Db } from '../db/db.ts';
import type { Member } from './rollout.ts';

/** The name of each member and the word a change names them by, in the order given; one that is gone is left out. */
export async function memberNames(db: Db, orgId: string, who: readonly Member[]): Promise<{ readonly member: Member; readonly name: string; readonly ref: string }[]> {
  if (!who.length) return [];
  const [teams, people] = await Promise.all([
    db.query<{ id: string; name: string; slug: string }>('select id, name, slug from teams where org_id = $1 and id = any($2::text[])', [orgId, who.filter((m) => m.kind === 'team').map((m) => m.id)]),
    db.query<{ id: string; name: string; email: string }>('select id, coalesce(display_name, email, subject) as name, lower(coalesce(email, subject)) as email from users where org_id = $1 and disabled_at is null and id = any($2::text[])', [orgId, who.filter((m) => m.kind === 'user').map((m) => m.id)]),
  ]);
  const named = new Map([...teams.map((t): [string, { name: string; ref: string }] => [`team ${t.id}`, { name: t.name, ref: `team:${t.slug}` }]), ...people.map((u): [string, { name: string; ref: string }] => [`user ${u.id}`, { name: u.name, ref: u.email }])]);
  return who.flatMap((member) => {
    const n = named.get(`${member.kind} ${member.id}`);
    return n ? [{ member, ...n }] : [];
  });
}

/** The words a text names members by. */
export const memberRefs = async (db: Db, orgId: string, who: readonly Member[]): Promise<string[]> => (await memberNames(db, orgId, who)).map((m) => m.ref);

/** The members a text names, each once; a team or person nobody knows is refused by name. */
export async function membersOf(db: Db, orgId: string, refs: readonly string[]): Promise<Member[]> {
  const out = new Map<string, Member>();
  for (const ref of refs) {
    const s = await subjectOf(db, orgId, ref, 'they start with everyone else when they do');
    out.set(`${s.kind} ${s.id}`, s);
  }
  return [...out.values()];
}
