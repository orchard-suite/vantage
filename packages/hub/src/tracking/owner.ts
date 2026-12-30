/**
 * Who answers for an item, who it was handed to, and the scope it serves
 * (VAN-3024). An owner is a person or a team, named as `me`, an email, or
 * `team:<slug>`; a person answers to every address they are known by
 * (`auth/people.ts`). A delegation hands the item to the owner's agents or
 * to one named agent. A scope is one of the tree's (VAN-3017); a new item
 * serves its workspace's, and with no owner takes that scope's steward,
 * then the person who asked for it, then its space's owner (VAN-0014),
 * except in a space a tracker mirrors, whose tracker sets the owner.
 */
import { ownSpace } from '../areas/area.ts';
import { personLabels } from '../auth/people.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { agentLabels, agentLabel } from '../auth/agents.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { liveMirrors } from './mirrored.ts';
import type { Delegation, ItemState, Owner } from './state.ts';
import { addressesIn, personByAddress } from '../auth/people.ts';
import { scopeNow } from '../scopes/now.ts';
import { currentWork } from '../load/work.ts';
import { people, spaces, teams } from '../shared/facts.ts';
import { shared } from '../shared/held.ts';
import { mayStart } from '../starters.ts';
import { scopeRows } from '../scopes/repo.ts';
import { underSql } from './item-facts.ts';

/** The owner a caller names: `me`, a person by email, or `team:<slug>`. */
export async function ownerOf(db: Db, p: Principal, who: string): Promise<Owner> {
  const w = who.trim();
  if (w === 'me') return { kind: 'user', id: p.userId };
  // A rule gives an item to its asker or to who started it, whom it knows by id (VAN-3176).
  if (p.rule && w.startsWith('user:')) return { kind: 'user', id: w.slice(5) };
  const found = await namedOwner(db, p.orgId, w);
  if (!found) throw new HttpError(404, w.startsWith('team:') ? `no team ${w.slice(5)} in this organization` : `no person ${w} in this organization; name an owner as me, an email, or team:<slug>`);
  return found;
}

/** A person by any address of theirs (or `person:<address>`) or a team by `team:<slug>`; undefined when the organization has neither. */
export async function namedOwner(db: Db, orgId: string, name: string): Promise<Owner | undefined> {
  if (name.startsWith('team:')) {
    const teams = await teamsNamed(db, orgId, name);
    return teams.length === 1 ? { kind: 'team', id: teams[0]! } : undefined;
  }
  const id = await personByAddress(db, orgId, name);
  return id ? { kind: 'user', id } : undefined;
}

/**
 * The hub teams a team name stands for, by id: the hub's team with that
 * slug, else the teams a scope of the tree by that name (`team:<slug>`, or
 * a team scope whose key is the slug) makes of the identity groups it
 * names, since a tree read from a catalog keeps its people in those.
 * `team:` before the slug is optional. Empty when the hub has neither.
 */
export async function teamsNamed(db: Db, orgId: string, name: string): Promise<string[]> {
  const slug = name.trim().replace(/^team:/, '');
  if (!slug) return [];
  const t = await teams(db, orgId);
  const own = t.bySlug.get(slug);
  if (own) return [own];
  const groups = new Set((await scopeRows(db, orgId)).filter((s) => s.id === `team:${slug}` || (s.kind === 'team' && s.id.split(':')[1] === slug)).flatMap((s) => s.groups ?? []));
  return [...t.byId.values()].filter((x) => x.externalGroup !== null && groups.has(x.externalGroup)).map((x) => x.id).sort();
}

/** A scope the tree has, or a refusal that names where the tree is read. */
export async function checkScope(db: Db, orgId: string, scope: string): Promise<string> {
  const id = await scopeNow(db, orgId, scope);
  if (!(await scopeRows(db, orgId)).some((s) => s.id === id)) throw badRequest(`no scope ${scope} in the scope tree; vantage_outline scopes lists them`);
  return id;
}

/**
 * Who answers for a scope: its steward as the tree names them. A person by
 * any address of theirs (or by the catalog's key, through the addresses
 * their catalog entry lists), a pending person when the tree names one who
 * has not signed in, or a team by `team:<slug>`; a steward that names another
 * scope of the tree (a program's team) is that scope's steward. Null when
 * the tree names nobody the hub knows, which the steward-unresolved
 * insight shows.
 */
export async function stewardOf(db: Db, orgId: string, scope: string): Promise<Owner | null> {
  return (await stewardsOf(db, orgId, [scope])).get(scope) ?? null;
}

/** Each scope's steward as stewardOf answers it, worked out once for the whole tree while the scopes, the teams, and the people stand still; every scope when none are named. */
export async function stewardsOf(db: Db, orgId: string, scopes?: readonly string[]): Promise<Map<string, Owner | null>> {
  const all = await shared(db, orgId, ['scopes', 'teams', 'people'], 'stewards', async () => {
    const [rows, t, folk] = await Promise.all([scopeRows(db, orgId), teams(db, orgId), people(db, orgId)]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const person = (raw: string): string | undefined => {
      const a = addressesIn([raw])[0];
      const id = a ? folk.byAddress.get(a) : undefined;
      return id && folk.byId.get(id)?.disabled === false ? id : undefined;
    };
    const named = (name: string): Owner | undefined => {
      if (name.startsWith('team:')) {
        const id = t.bySlug.get(name.slice(5));
        return id ? { kind: 'team', id } : undefined;
      }
      const id = person(name);
      return id ? { kind: 'user', id } : undefined;
    };
    const resolve = (scope: string): Owner | null => {
      const seen = new Set<string>();
      for (let at: string | undefined = scope; at && !seen.has(at) && seen.size < 10; ) {
        seen.add(at);
        const row = byId.get(at);
        if (!row?.steward) return null;
        const found = named(row.steward);
        if (found) return found;
        for (const address of row.stewardAddresses ?? []) {
          const id = person(address);
          if (id) return { kind: 'user', id };
        }
        at = byId.has(row.steward) ? row.steward : undefined;
      }
      return null;
    };
    return new Map(rows.map((r) => [r.id, resolve(r.id)]));
  });
  return new Map((scopes ?? [...all.keys()]).map((s) => [s, all.get(s) ?? null]));
}

/** Where a new item sits and who answers for it when the caller names neither. */
export interface Defaults {
  readonly scope: string | null;
  /** The steward of the scope it serves; in a person's own space with no scope, its person. */
  readonly steward: Owner | null;
  /** The person of a person's own space. */
  readonly person: Owner | null;
  /** Who answers for the item when nobody is named (VAN-0014 point 4): the steward, then the person who asked for it, then its space's owner. */
  readonly owner: Owner | null;
  /** Which rule named that owner; null when none did. */
  readonly rule: OwnerRule | null;
}

/** The rules that name an owner, in the order the hub tries them. */
export type OwnerRule = 'steward' | 'asker' | 'space';

/** Each rule in the words a person reads. */
export const RULE_WORDS: Readonly<Record<OwnerRule, string>> = { steward: "its scope's steward", asker: 'the person who asked for it', space: "its space's owner" };

/**
 * A new item's scope and owner when the caller names neither: its
 * workspace's scope, and that scope's steward. With no steward the hub
 * works the owner out before it asks anyone (VAN-0014 point 4): the person
 * who asked for the item, then its space's owner. `asker` is that person,
 * when one asked.
 */
export async function defaultsFor(db: Db, orgId: string, workspaceId: string, scope: string | null, asker?: string | null): Promise<Defaults> {
  const ws = (await spaces(db, orgId)).byId.get(workspaceId) ?? (await maybe<{ scope: string | null; kind: string; owner_user_id: string | null }>(db, 'select scope, kind, owner_user_id from workspaces where id = $1', [workspaceId]));
  // A person's own space answers to its person: a new item there with no owner is theirs (VANW-913).
  const person: Owner | null = ws && ownSpace(ws) && ws.owner_user_id ? { kind: 'user', id: ws.owner_user_id } : null;
  const at = scope ?? ws?.scope ?? null;
  const steward = at ? await stewardOf(db, orgId, at) : person;
  if (steward) return { scope: at, steward, person, owner: steward, rule: 'steward' };
  // A tracker sets a mirrored item's owner, never Vantage (VAN-3076).
  if ((await liveMirrors(db, [workspaceId])).size) return { scope: at, steward, person, owner: null, rule: null };
  if (asker) return { scope: at, steward, person, owner: { kind: 'user', id: asker }, rule: 'asker' };
  if (ws?.owner_user_id) return { scope: at, steward, person, owner: { kind: 'user', id: ws.owner_user_id }, rule: 'space' };
  return { scope: at, steward, person, owner: null, rule: null };
}

/** Whether the caller is the item's owner: the person, or a member of the team. */
export function isOwner(owner: Owner | null, caller: { readonly userId: string; readonly teamIds: readonly string[] }): boolean {
  if (!owner) return false;
  return owner.kind === 'user' ? owner.id === caller.userId : caller.teamIds.includes(owner.id);
}

/**
 * What `delegate` names: true hands the item to any agent acting for its
 * owner; an agent's id, or the name of one of the caller's own agents,
 * hands it to that agent alone; false takes it back. The owner delegates,
 * and so does whoever may start builders in its space (VAN-2045), whose
 * true hands it to agents acting for them, never the owner's.
 */
export async function delegationOf(db: Db, p: Principal, item: Pick<ItemState, 'key' | 'workspaceId'> & { readonly owner: Owner | null }, to: boolean | string): Promise<Delegation | null> {
  if (!item.owner) throw badRequest(`${item.key} has no owner; assign it (owner: me) before it is delegated`);
  const owns = isOwner(item.owner, p);
  if (!owns && (to === false || !(await mayStart(db, p.userId, item.workspaceId)))) throw forbidden(`only ${item.key}'s owner ${to === false ? 'takes it back from agents' : 'delegates it, or someone who may start builders in its space'}`);
  if (to === false) return null;
  if (to === true) return { agentId: null, userId: owns ? null : p.userId, by: p.userId };
  const byId = await maybe<{ id: string; user_id: string }>(db, 'select id, user_id from agents where org_id = $1 and id = $2 and revoked_at is null', [p.orgId, to]);
  if (byId) return { agentId: byId.id, userId: byId.user_id, by: p.userId };
  const mine = await db.query<{ id: string; user_id: string; name: string; host: string | null }>('select id, user_id, name, host from agents where user_id = $1 and revoked_at is null order by created_at desc', [p.userId]);
  const named = mine.filter((a) => a.name === to || agentLabel(a) === to);
  if (named.length === 1) return { agentId: named[0]!.id, userId: named[0]!.user_id, by: p.userId };
  throw badRequest(`${named.length ? 'more than one' : 'no'} agent ${to}; name it by its id (${mine.map((a) => `${a.id} ${agentLabel(a)}`).join(', ') || 'you have no agents'}), or delegate: true for any agent acting for the owner`);
}

/** Each owner's label: a person's email, or `team:<slug>`. */
export async function ownerLabels(db: Db, owners: readonly (Owner | null)[]): Promise<Map<string, string>> {
  const users = [...new Set(owners.filter((o): o is Owner => o?.kind === 'user').map((o) => o.id))];
  const ids = [...new Set(owners.filter((o): o is Owner => o?.kind === 'team').map((o) => o.id))];
  const out = new Map<string, string>();
  if (users.length) for (const [id, label] of await personLabels(db, users)) out.set(`user:${id}`, label);
  if (!ids.length) return out;
  const org = currentWork()?.org;
  const held = org ? (await teams(db, org)).byId : undefined;
  const rest = ids.filter((id) => !held?.has(id));
  for (const id of ids) if (held?.has(id)) out.set(`team:${id}`, `team:${held.get(id)!.slug}`);
  if (rest.length) for (const r of await db.query<{ id: string; slug: string }>('select id, slug from teams where id = any($1::text[])', [rest])) out.set(`team:${r.id}`, `team:${r.slug}`);
  return out;
}

export const ownerKey = (o: Owner): string => `${o.kind}:${o.id}`;

/** A delegation in one line: to whom, and by whom. */
export async function delegationText(db: Db, item: Pick<ItemState, 'owner' | 'delegate'>): Promise<string | undefined> {
  const d = item.delegate;
  if (!d) return undefined;
  const people = await ownerLabels(db, [item.owner, { kind: 'user', id: d.by }, ...(d.userId ? [{ kind: 'user' as const, id: d.userId }] : [])]);
  const by = people.get(`user:${d.by}`) ?? 'a person';
  if (!d.agentId) return `to agents of ${d.userId ? (people.get(`user:${d.userId}`) ?? 'a person') : item.owner ? (people.get(ownerKey(item.owner)) ?? 'its owner') : 'its owner'}, by ${by}`;
  const agent = (await agentLabels(db, [d.agentId])).get(d.agentId) ?? 'an agent';
  return `to ${agent} for ${d.userId ? (people.get(`user:${d.userId}`) ?? 'a person') : 'a person'}, by ${by}`;
}

/**
 * A scope's tree as a list of items reads it, from the facts every process
 * holds (VAN-3123 point 4): the scope and every scope under it, and the
 * scopes under it whose work a space of their own keeps (each scope a live
 * space serves, by its program, else its scope, and every scope under
 * one). A scope the tree does not hold has no scopes, and only the spaces
 * that name it as their program serve it.
 */
export interface ScopeTree {
  readonly id: string;
  readonly under: readonly string[];
  readonly kept: readonly string[];
}

/** The tree of scope `id`, worked out once a request from the held scopes and spaces. */
export async function scopeTree(db: Db, orgId: string, id: string): Promise<ScopeTree> {
  const [rows, s] = await Promise.all([scopeRows(db, orgId), spaces(db, orgId)]);
  const kids = new Map<string, string[]>();
  for (const r of rows) if (r.parent) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r.id]);
  const below = (from: string, into: Set<string>): Set<string> => {
    for (const k of kids.get(from) ?? []) if (!into.has(k)) below(k, into.add(k));
    return into;
  };
  const under = rows.some((r) => r.id === id) ? [...below(id, new Set([id]))] : [];
  const served = new Set(s.rows.filter((w) => w.disabled_at === null).flatMap((w) => (w.program ?? w.scope) !== null ? [(w.program ?? w.scope)!] : []));
  const kept = new Set<string>();
  for (const t of below(id, new Set())) if (served.has(t) && !kept.has(t)) below(t, kept.add(t));
  return { id, under, kept: [...kept] };
}

/** The values the condition of `scopeSql` reads, in its order: the tree's scopes, the scope, and with own the scopes kept below. */
export const scopeArgs = (t: ScopeTree, own = false): unknown[] => (own ? [[...t.under], t.id, [...t.kept]] : [[...t.under], t.id]);

/** Whether a space under the scope keeps work of its own, so the scope's own work is less than its tree's. */
export async function keepsBelow(db: Db, orgId: string, scope: string): Promise<boolean> {
  return (await scopeTree(db, orgId, scope)).kept.length > 0;
}

/**
 * The condition a list of items (aliased `i`) adds to hold the items in a
 * scope and every scope under it, read from each item's kept facts
 * (VAN-3123 point 1) by index: an item belongs to its own scope, else its
 * space's, else the native space's a mirror sits under (VAN-3076). A
 * space's items also serve the program it names, and that program alone,
 * never its ancestors (VAN-3017). `org` is the parameter that holds the
 * organization, and from `n` the values `scopeArgs` gives, in its order.
 * With `own`, it holds only the work the scope keeps itself: the work of
 * a scope under it that a space of its own keeps is left to that space.
 */
export function scopeSql(org: number, n: number, own = false): string {
  const tree = underSql(`$${org}`, `$${n}::text[]`, `array[$${n + 1}::text]`);
  if (!own) return tree;
  const keeps = `coalesce(i.scope, (select coalesce(w.program, s.program, w.scope, s.scope) from workspaces w left join workspaces s on s.id = w.sister_id where w.id = i.workspace_id))`;
  return `(${tree} and not coalesce(${keeps} = any($${n + 2}::text[]), false))`;
}
