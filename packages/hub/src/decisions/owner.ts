/**
 * Who owns a record (VAN-3073). A record belongs to the scope of its
 * registry's workspace, and its owner is that scope's authority: the
 * person the hub resolves the scope's steward to, following a steward that
 * names another scope (a program's team, say), a pending person included.
 * A workspace with no scope, or a steward that is no person, gives none.
 * A record names its owner by an address of theirs, the way the tree and
 * every other owner on the hub name a person (VAN-3024).
 *
 * Every person a record names (its owner, deciders, and authors) is kept
 * as the address their account goes by, whichever address or name the
 * writer gave, so a page shows one person by one name. An address nobody
 * holds yet stays, for the person who signs in with it; a name that is
 * no address and no one's name on the hub is refused, with the people it
 * may mean.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest, type HttpError } from '../http.ts';
import { personByAddress } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { stewardOf } from '../tracking/owner.ts';
import { once } from '../load/loader.ts';
import { labelOf, people, requestOrg, spaces } from '../shared/facts.ts';

/** The owner scope of a workspace; null when it belongs to the whole estate. */
export async function workspaceScope(db: Db, workspaceId: string): Promise<string | null> {
  const org = requestOrg();
  const held = org ? (await spaces(db, org)).byId : undefined;
  const w = held?.get(workspaceId);
  // An area sits under no scope: it is part of its space, and answers to the space's (VAN-2033).
  if (w) return w.scope ?? (w.area_of ? (held!.get(w.area_of)?.scope ?? null) : null);
  return once(`workspace-scope\n${workspaceId}`, ['workspaces'], async () => (await maybe<{ scope: string | null }>(db, 'select coalesce(w.scope, s.scope) as scope from workspaces w left join workspaces s on s.id = w.area_of where w.id = $1', [workspaceId]))?.scope ?? null);
}

/** The person who holds a scope's authority, by an address of theirs; null when the scope's steward is no person. */
export async function scopeOwner(db: Db, orgId: string, scope: string | null): Promise<string | null> {
  const steward = scope ? await stewardOf(db, orgId, scope) : null;
  return steward?.kind === 'user' ? await writerName(db, steward.id) : null;
}

/** An item owner as an event names it: an address, lower-cased with no `person:`, or the name as written when it is none. */
export const ownerName = (raw: string): string => normalAddress(raw) ?? raw.trim();

/** A record's people by field, as a write gives them. */
type PersonField = 'owner' | 'deciders' | 'authors';
export type RecordPeople = { readonly [K in PersonField]?: readonly string[] | undefined };

/** How many people a refusal offers for one name it could not place. */
const MAY_MEAN = 3;

/**
 * Each person these fields name, as the address their account goes by, in the order given and each once.
 * Refuses, in one answer, every name that names nobody or several people, with the people it may mean.
 */
export async function recordPeople(db: Db, orgId: string, fields: RecordPeople): Promise<{ [K in PersonField]?: string[] }> {
  const all = Object.values(fields).flatMap((raws) => raws ?? []);
  const { placed, misses } = await placeEach(db, orgId, all);
  if (misses.size) {
    const named = Object.entries(fields).flatMap(([field, raws]) => [...new Set(raws ?? [])].flatMap((raw) => (misses.has(raw) ? [`${field}: ${misses.get(raw)}`] : [])));
    throw unplaced(named);
  }
  const out: { [K in PersonField]?: string[] } = {};
  for (const [field, raws] of Object.entries(fields) as [PersonField, readonly string[] | undefined][]) if (raws) out[field] = [...new Set(raws.map((r) => placed.get(r)!))];
  return out;
}

/** The refusal for names a record cannot keep. */
export const unplaced = (misses: readonly string[]): HttpError => badRequest(`a record names each person by an address of theirs or the name the hub shows for them. ${misses.join('; ')}`, { unplaced: misses });

/** The address each name places, and why each other one places none. */
export async function placeEach(db: Db, orgId: string, raws: readonly string[]): Promise<{ placed: Map<string, string>; misses: Map<string, string> }> {
  const placed = new Map<string, string>();
  const misses = new Map<string, string>();
  for (const raw of new Set(raws)) {
    const found = await recordAddress(db, orgId, raw);
    if (typeof found === 'string') placed.set(raw, found);
    else misses.set(raw, found.miss);
  }
  return { placed, misses };
}

interface Person {
  readonly id: string;
  readonly name: string | null;
  readonly email: string | null;
}

/** The address a record keeps for one name, or why it keeps none. */
async function recordAddress(db: Db, orgId: string, raw: string): Promise<string | { miss: string }> {
  const name = raw.trim();
  const address = normalAddress(name);
  if (address) {
    const id = await personByAddress(db, orgId, address);
    return (id && (await accountAddress(db, id))) ?? address;
  }
  const named = await db.query<Person>(
    "select id, btrim(display_name) as name, lower(email) as email from users where org_id = $1 and disabled_at is null and lower(btrim(coalesce(display_name, ''))) = $2 order by email nulls last, id",
    [orgId, name.toLowerCase()],
  );
  const reachable = [...new Set(named.flatMap((u) => (u.email ? [u.email] : [])))];
  if (reachable.length === 1) return reachable[0]!;
  if (reachable.length > 1) return { miss: `"${name}" is the name of ${reachable.length} people (${reachable.join(', ')}); name one by address` };
  if (named.length) return { miss: `"${name}" has no address on this hub; name them by their email` };
  const may = await mayMean(db, orgId, name);
  return { miss: `"${name}" names nobody on this hub${may.length ? `; it may mean ${may.map((u) => `${u.name} (${u.email})`).join(', ')}` : ''}` };
}

/** The address a person's account goes by, when it has one. */
async function accountAddress(db: Db, userId: string): Promise<string | undefined> {
  return (await maybe<{ email: string | null }>(db, 'select lower(email) as email from users where id = $1', [userId]))?.email ?? undefined;
}

/** People whose name shares a word with this one, the last word (a family name) first. */
async function mayMean(db: Db, orgId: string, name: string): Promise<Person[]> {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}'-]+/u).filter((w) => w.length > 2).reverse();
  if (!words.length) return [];
  return db.query<Person>(
    `select u.id, btrim(u.display_name) as name, lower(u.email) as email
       from users u join unnest($2::text[]) with ordinality as w(word, n) on w.word = any(regexp_split_to_array(lower(btrim(u.display_name)), '\\s+'))
      where u.org_id = $1 and u.disabled_at is null and u.email is not null
      group by u.id order by min(w.n), name limit $3`,
    [orgId, words, MAY_MEAN],
  );
}

/** The person a name means on this hub: any address of theirs, else the name the hub shows for them, ignoring case. */
export async function personNamed(db: Db, orgId: string, name: string): Promise<string | undefined> {
  const byAddress = await personByAddress(db, orgId, name);
  if (byAddress) return byAddress;
  return (await maybe<{ id: string }>(db, 'select id from users where org_id = $1 and disabled_at is null and lower(coalesce(display_name, subject)) = $2 limit 1', [orgId, name.trim().toLowerCase()]))?.id;
}

/** How a person is named on a record: the address their account goes by, else the name the hub shows for them. */
export async function writerName(db: Db, userId: string): Promise<string | null> {
  const org = requestOrg();
  const held = org ? (await people(db, org)).byId.get(userId) : undefined;
  if (held) return labelOf(held);
  return (await maybe<{ label: string | null }>(db, 'select coalesce(lower(email), display_name, subject) as label from users where id = $1', [userId]))?.label ?? null;
}
