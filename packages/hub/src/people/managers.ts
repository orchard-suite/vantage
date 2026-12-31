/**
 * Each person's manager, as the catalog relates them (VAN-3088, VAN-3094),
 * and each person's id in the time system, as the catalog carries it
 * (VAN-3097), and what they do, the team they do it in, and where they
 * work, for their profile (VAN-5102).
 * The scope setting's `people` names the catalog's kind for people and the
 * relation from a person to their manager; each catalog fill reads every
 * present person of that kind, matches both ends to people in the hub by
 * the addresses their entries list, and replaces the organization's rows
 * whole; the same for the field that holds their time system id. A person
 * the hub does not know yet is left out until they are.
 */
import type { ObservedModel } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { addressesIn, peopleByAddress } from '../auth/people.ts';

/** How the catalog names its people: their kind, and the relation to their manager. */
export interface PeopleSetting {
  readonly kind: string;
  readonly manager?: string | undefined;
  readonly timeId?: string | undefined;
  readonly role?: string | undefined;
  readonly team?: string | undefined;
  readonly office?: string | undefined;
}

/** What the catalog says of a person's work: what they do, the team they do it in, and where. */
interface Work {
  readonly role?: string;
  readonly team?: string;
  readonly office?: string;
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

/** Each present person of the kind with a time system id, as their addresses and that id. */
export function timeIdsInModel(model: ObservedModel, people: PeopleSetting, fields: readonly string[]): { person: string[]; timeId: string }[] {
  const field = people.timeId;
  if (!field) return [];
  return Object.values(model.entities).flatMap((e) => {
    if (e.missingSince !== undefined || (e.type !== people.kind && !e.tags.includes(people.kind))) return [];
    const v = e.facts[field];
    const id = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
    return id ? [{ person: addressesOf(e.facts, fields), timeId: id }] : [];
  });
}

/** Each present person of the kind with a role, a team, or an office, as the catalog writes them: what their profile says under their name. */
export function rolesInModel(model: ObservedModel, people: PeopleSetting, fields: readonly string[]): ({ person: string[] } & Work)[] {
  if (!people.role && !people.team && !people.office) return [];
  const byId = new Map(Object.values(model.entities).map((e) => [e.id, e]));
  // A team may be a field of theirs, or a thing of the catalog they are related to.
  const teams = new Map(Object.values(model.relations).flatMap((r) => (r.missingSince === undefined && r.label === people.team && byId.has(r.to) ? [[r.from, byId.get(r.to)!.name] as const] : [])));
  return Object.values(model.entities).flatMap((e) => {
    if (e.missingSince !== undefined || (e.type !== people.kind && !e.tags.includes(people.kind))) return [];
    const said = (field: string | undefined): string | undefined => {
      const v = field ? e.facts[field] : undefined;
      return typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : undefined;
    };
    const role = said(people.role);
    const team = said(people.team) ?? teams.get(e.id);
    const office = said(people.office);
    return role || team || office ? [{ person: addressesOf(e.facts, fields), ...(role ? { role } : {}), ...(team ? { team } : {}), ...(office ? { office } : {}) }] : [];
  });
}

/** Each present person of the kind whose team, by the relation the setting names, is one of the tree's scopes: their addresses and that scope. */
export function placesInModel(model: ObservedModel, people: PeopleSetting, fields: readonly string[], scopes: ReadonlySet<string>): { person: string[]; scope: string }[] {
  if (!people.team) return [];
  const present = new Map(Object.values(model.entities).filter((e) => e.missingSince === undefined && (e.type === people.kind || e.tags.includes(people.kind))).map((e) => [e.id, e]));
  return Object.values(model.relations).flatMap((r) => {
    const from = r.missingSince === undefined && r.label === people.team && scopes.has(r.to) ? present.get(r.from) : undefined;
    return from ? [{ person: addressesOf(from.facts, fields), scope: r.to }] : [];
  });
}

/** Replaces where the organization's people work, by every address of theirs, those the hub does not know too: a gateway may know them by one. A place an administrator picked by hand stays until the catalog names one. Answers how many people it kept. */
export async function replacePlaces(db: Db, orgId: string, found: readonly { person: readonly string[]; scope: string }[]): Promise<number> {
  const known = await peopleByAddress(db, orgId, found.flatMap((x) => x.person));
  const rows = new Map(found.flatMap((x) => {
    const user = x.person.map((a) => known.get(a)).find((id) => id !== undefined) ?? null;
    return x.person.map((address) => [address, { user, scope: x.scope }] as const);
  }));
  await db.transaction(async (tx) => {
    await tx.query('delete from person_places where org_id = $1 and not by_hand and address <> all($2::text[])', [orgId, [...rows.keys()]]);
    await tx.query(
      `insert into person_places as p (org_id, address, user_id, scope) select $1, * from unnest($2::text[], $3::text[], $4::text[])
         on conflict (org_id, address) do update set user_id = excluded.user_id, scope = excluded.scope, by_hand = false where (p.user_id, p.scope, p.by_hand) is distinct from (excluded.user_id, excluded.scope, false)`,
      [orgId, [...rows.keys()], [...rows.values()].map((r) => r.user), [...rows.values()].map((r) => r.scope)],
    );
  });
  return found.length;
}

/** Replaces what the organization's people do, their teams, and their offices, with the ones whose person the hub knows; answers how many it kept. */
export async function replaceRoles(db: Db, orgId: string, found: readonly ({ person: readonly string[] } & Work)[]): Promise<number> {
  const known = await peopleByAddress(db, orgId, found.flatMap((x) => x.person));
  const rows = new Map<string, Work>();
  for (const x of found) {
    const user = x.person.map((a) => known.get(a)).find((id) => id !== undefined);
    if (user) rows.set(user, x);
  }
  const ids = [...rows.keys()];
  // Only what changed is written: each write here moves the number every open panel carries.
  await db.transaction(async (tx) => {
    await tx.query('delete from person_roles where org_id = $1 and user_id <> all($2::text[])', [orgId, ids]);
    await tx.query(
      `insert into person_roles as r (org_id, user_id, role, team, office) select $1, * from unnest($2::text[], $3::text[], $4::text[], $5::text[])
         on conflict (org_id, user_id) do update set role = excluded.role, team = excluded.team, office = excluded.office where (r.role, r.team, r.office) is distinct from (excluded.role, excluded.team, excluded.office)`,
      [orgId, ids, [...rows.values()].map((r) => r.role ?? null), [...rows.values()].map((r) => r.team ?? null), [...rows.values()].map((r) => r.office ?? null)],
    );
  });
  return rows.size;
}

/** Replaces the organization's time system ids with the ones whose person the hub knows; answers how many it kept. */
export async function replaceTimeIds(db: Db, orgId: string, pairs: readonly { person: readonly string[]; timeId: string }[]): Promise<number> {
  const known = await peopleByAddress(db, orgId, pairs.flatMap((x) => x.person));
  const rows = new Map<string, string>();
  for (const x of pairs) {
    const user = x.person.map((a) => known.get(a)).find((id) => id !== undefined);
    if (user) rows.set(x.timeId, user);
  }
  await db.transaction(async (tx) => {
    await tx.query('delete from person_time_ids where org_id = $1', [orgId]);
    for (const [timeId, user] of rows) await tx.query('insert into person_time_ids (org_id, time_id, user_id) values ($1, $2, $3)', [orgId, timeId, user]);
  });
  return rows.size;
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
  // Only what changed is written: each write here works out again who the managers of a space's owner are.
  await db.transaction(async (tx) => {
    await tx.query('delete from person_managers where org_id = $1 and user_id <> all($2::text[])', [orgId, [...rows.keys()]]);
    await tx.query(
      `insert into person_managers as m (org_id, user_id, manager_id) select $1, * from unnest($2::text[], $3::text[])
         on conflict (org_id, user_id) do update set manager_id = excluded.manager_id where m.manager_id is distinct from excluded.manager_id`,
      [orgId, [...rows.keys()], [...rows.values()]],
    );
  });
  return rows.size;
}

/** Puts somebody in a department by hand; false where the directory already says one, whose word stands. */
export async function placeByHand(db: Db, orgId: string, who: { readonly id: string; readonly addresses: readonly string[]; readonly place: string }): Promise<boolean> {
  return db.transaction(async (tx) => {
    const known = await tx.query('select 1 from person_places where org_id = $1 and (user_id = $2 or address = any($3::text[])) and not by_hand limit 1', [orgId, who.id, who.addresses]);
    if (known.length) return false;
    await tx.query('delete from person_places where org_id = $1 and by_hand and (user_id = $2 or address = any($3::text[]))', [orgId, who.id, who.addresses]);
    await tx.query('insert into person_places (org_id, address, user_id, scope, by_hand) values ($1, $2, $3, $4, true)', [orgId, who.addresses[0], who.id, who.place]);
    return true;
  });
}
