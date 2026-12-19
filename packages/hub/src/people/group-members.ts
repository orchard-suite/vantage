/**
 * The groups of a person who never signed in, from the catalog. A sign-in's
 * groups claim says which groups a person is in, so until their first
 * sign-in the hub would know none, and the spaces a group opens would stay
 * shut to them, in view as too (VAN-2019). Where the setting names the
 * relation that lists a scope's people (`members: { team: people }`), each
 * catalog fill puts every pending person in the teams of the groups it
 * lists them in, and takes them out of the rest. A person who signed in is
 * never touched: their own sign-in keeps their groups.
 */
import type { ObservedModel } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { teamForGroup } from '../auth/identity.ts';
import { peopleByAddress } from '../auth/people.ts';
import { addressFacts, groupNamer, kindOf } from '../scopes/catalog.ts';
import type { CatalogSetting } from '../scopes/setting.ts';

/** One group and the people the catalog lists in it, each as the addresses their entry lists. */
export interface GroupPeople {
  readonly group: string;
  readonly people: readonly (readonly string[])[];
}

/** Each group a scope's entry names, with the people its members relation lists; empty when the setting names no members relation. */
export function groupPeopleInModel(model: ObservedModel, setting: Pick<CatalogSetting, 'kinds' | 'addresses' | 'groups' | 'groupClaim' | 'members'> & Partial<Pick<CatalogSetting, 'kindFrom'>>): GroupPeople[] {
  if (!Object.keys(setting.members).length) return [];
  const present = new Map(Object.values(model.entities).filter((e) => e.missingSince === undefined).map((e) => [e.id, e]));
  const relations = Object.values(model.relations).filter((r) => r.missingSince === undefined);
  const groupsOf = groupNamer(model, setting);
  const people = new Map<string, string[][]>();
  for (const e of present.values()) {
    const kind = kindOf(e, setting);
    const via = kind === undefined ? undefined : setting.members[kind];
    if (kind === undefined || via === undefined) continue;
    const listed = relations.filter((r) => r.from === e.id && r.label === via).map((r) => addressFacts(present.get(r.to)?.facts, setting.addresses)).filter((a) => a.length);
    for (const group of groupsOf(e.id, kind)) people.set(group, [...(people.get(group) ?? []), ...listed]);
  }
  return [...people].map(([group, listed]) => ({ group, people: listed })).sort((a, b) => a.group.localeCompare(b.group));
}

/** Puts each pending person in the teams of the groups the catalog lists them in, and takes them out of every other group's team; answers the moves. */
export async function replacePendingTeams(db: Db, orgId: string, groups: readonly GroupPeople[], log: Logger): Promise<{ joined: number; left: number }> {
  const holders = await peopleByAddress(db, orgId, groups.flatMap((g) => g.people.flat()));
  const pending = new Set((await db.query<{ id: string }>('select id from users where org_id = $1 and pending_since is not null and disabled_at is null', [orgId])).map((r) => r.id));
  return db.transaction(async (tx) => {
    const wanted = new Set<string>();
    for (const g of groups) {
      const users = [...new Set(g.people.flatMap((addresses) => { const u = addresses.map((a) => holders.get(a)).find((x) => x !== undefined); return u && pending.has(u) ? [u] : []; }))];
      if (!users.length) continue;
      const team = await teamForGroup(tx, orgId, g.group, log);
      for (const u of users) wanted.add(`${team} ${u}`);
    }
    const had = await tx.query<{ team_id: string; user_id: string }>(
      'select m.team_id, m.user_id from team_members m join teams t on t.id = m.team_id join users u on u.id = m.user_id where m.org_id = $1 and t.external_group is not null and u.pending_since is not null',
      [orgId],
    );
    const have = new Set(had.map((r) => `${r.team_id} ${r.user_id}`));
    const gone = had.filter((r) => !wanted.has(`${r.team_id} ${r.user_id}`));
    const add = [...wanted].filter((k) => !have.has(k)).map((k) => k.split(' ') as [string, string]);
    for (const r of gone) await tx.query('delete from team_members where team_id = $1 and user_id = $2', [r.team_id, r.user_id]);
    for (const [team, user] of add) await tx.query('insert into team_members (org_id, team_id, user_id) values ($1, $2, $3) on conflict do nothing', [orgId, team, user]);
    return { joined: add.length, left: gone.length };
  });
}
