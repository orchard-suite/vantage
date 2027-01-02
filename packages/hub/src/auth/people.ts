/**
 * People by address (VAN-3024). A person is one user with every address
 * they are known by: each one a sign-in carried (its email, preferred
 * username, and UPN claims), the one the scope tree names them by, and any
 * an admin adds. An owner, a steward, a role, a mention, a watcher, and a
 * hold name a person by any of them, and every such name resolves here,
 * never by a user's one stored email.
 *
 * A steward the scope tree names who has never signed in is a pending
 * person: a user with only that address. They own what names them, and
 * their first sign-in by any of their addresses makes the row theirs. A
 * person a tracker names who has never signed in is one too (VAN-3090),
 * known by their tracker account and shown by the name the tracker gives.
 * A git identity a person's catalog entry lists is one of their addresses
 * too (VAN-3098), so a commit by it counts for them.
 */
import { byIds } from '../load/loader.ts';
import { normalAddress, type PersonAddress } from './address.ts';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { labelOf, people, requestOrg, teams } from '../shared/facts.ts';

/** Where the hub learned an address. */
export type AddressSource = 'sign-in' | 'scope-tree' | 'admin' | 'tracker' | 'catalog';


/** The distinct addresses among these names, each normal. */
export function addressesIn(raws: readonly (string | null | undefined)[]): PersonAddress[] {
  return [...new Set(raws.map(normalAddress).filter((a): a is PersonAddress => a !== undefined))];
}

/** The person each address names, by normal address; a disabled person names nobody. */
export async function peopleByAddress(db: Db, orgId: string, raws: readonly string[]): Promise<Map<string, string>> {
  const want = addressesIn(raws);
  if (!want.length) return new Map();
  const all = await people(db, orgId);
  return new Map(want.flatMap((a) => {
    const id = all.byAddress.get(a);
    return id && all.byId.get(id)?.disabled === false ? [[a, id] as const] : [];
  }));
}

/** The person an address (or `person:<address>`) names, when the organization has one. A person a tracker named who has no email yet is known by their account there, `tracker:<site host>/<account id>` (VAN-3090). */
export async function personByAddress(db: Db, orgId: string, raw: string): Promise<string | undefined> {
  const a = normalAddress(raw);
  if (a) return (await peopleByAddress(db, orgId, [a])).get(a);
  const account = raw.trim().toLowerCase();
  if (!/^tracker:[^\s/]+\/\S+$/.test(account)) return undefined;
  const all = await people(db, orgId);
  const id = all.byAddress.get(account);
  return id && all.byId.get(id)?.disabled === false ? id : undefined;
}

/** Whether a name (an address, or `person:<address>`) is one of this person's. */
export async function knownAs(db: Db, orgId: string, userId: string, raw: string): Promise<boolean> {
  return (await personByAddress(db, orgId, raw)) === userId;
}

/** Every address a person is known by, the first learned first. */
export async function addressesOf(db: Db, userId: string): Promise<string[]> {
  return (await db.query<{ address: string }>('select address from person_addresses where user_id = $1 order by learned_at, address', [userId])).map((r) => r.address);
}

/**
 * Each of these names as the hub shows it: an address a person holds
 * becomes the address their account goes by, so one person reads as one
 * name whichever alias named them; any other name stays as written.
 */
export async function accountNames(db: Db, orgId: string, names: readonly string[]): Promise<Map<string, string>> {
  if (!addressesIn(names).length) return new Map();
  const all = await people(db, orgId);
  return new Map(names.flatMap((n) => {
    const email = all.byId.get(all.byAddress.get(normalAddress(n) ?? '') ?? '')?.email;
    return email ? [[n, email.toLowerCase()] as const] : [];
  }));
}

/** The organization's people as a page draws them: the name and the photo each address's person goes by, and each team's name by `team:<slug>`. */
export interface OrgPeople {
  readonly names: ReadonlyMap<string, string>;
  /** The photo each address's person keeps, by its name in the store; a disabled person shows none. */
  readonly photos: ReadonlyMap<string, string>;
  /** The address each person's account goes by, by their id: how a page that names someone by id finds their name and face. */
  readonly accounts: ReadonlyMap<string, string>;
}

/**
 * The name and photo each address's person goes by, for every address in
 * the organization whose person has either, in one read: what a page shows
 * where a record, an item, or a sentence names someone by an address.
 */
export async function orgPeople(db: Db, orgId: string): Promise<OrgPeople> {
  const [all, groups] = await Promise.all([people(db, orgId), teams(db, orgId)]);
  const rows = all.addresses.flatMap(({ address, userId }) => {
    const u = all.byId.get(userId);
    if (!u) return [];
    const name = (u.displayName ?? '').trim();
    const photo = u.disabled ? null : u.photo;
    return name || photo ? [{ address, userId, account: u.email?.toLowerCase() ?? null, name, photo }] : [];
  });
  return {
    names: new Map([...[...groups.byId.values()].map((t) => [`team:${t.slug}`, t.name] as const), ...rows.filter((r) => r.name && !normalAddress(r.name)).map((r) => [r.address, r.name] as const)]),
    photos: new Map(rows.flatMap((r) => (r.photo ? [[r.address, r.photo] as const] : []))),
    // The account's own address when it holds it, else any it holds: a later entry wins.
    accounts: new Map([...rows, ...rows.filter((r) => r.address === r.account)].map((r) => [r.userId, r.address])),
  };
}

/** The name each address's person goes by, for every address in the organization whose person has a display name. */
export const displayNames = async (db: Db, orgId: string): Promise<ReadonlyMap<string, string>> => (await orgPeople(db, orgId)).names;

/** Who holds each of these addresses now, disabled or not, and whether they are pending. */
export async function holdersOf(db: Db, orgId: string, addresses: readonly string[]): Promise<Map<string, { userId: string; pending: boolean; disabled: boolean }>> {
  if (!addresses.length) return new Map();
  const all = await people(db, orgId);
  return new Map(addresses.flatMap((a) => {
    const u = all.byId.get(all.byAddress.get(a) ?? '');
    return u ? [[a, { userId: u.id, pending: u.pending, disabled: u.disabled }] as const] : [];
  }));
}

/** A pending person known by these addresses, none of which anyone holds, by the name the scope tree gives them; answers their id. Call inside a transaction. */
export async function pendingPerson(tx: Db, orgId: string, addresses: readonly string[], name?: string): Promise<string | undefined> {
  const [first, ...rest] = addressesIn(addresses);
  if (!first) return undefined;
  const id = randomId();
  const made = await tx.query<{ id: string }>('insert into users (id, org_id, subject, email, display_name, pending_since) values ($1, $2, $3, $4, $5, now()) on conflict (org_id, subject) do nothing returning id', [id, orgId, `pending:${first}`, first, name?.trim() || null]);
  if (!made.length) return undefined;
  for (const address of [first, ...rest]) await tx.query("insert into person_addresses (org_id, address, user_id, source) values ($1, $2, $3, 'scope-tree') on conflict do nothing", [orgId, address, id]);
  return id;
}

/**
 * A tracker account as the hub keys it (VAN-3090): `tracker:<site host>/<account id>`,
 * from the URL of a ticket on that site; undefined when the URL does not read.
 */
export function trackerAddress(ticketUrl: string, account: string): string | undefined {
  const id = account.trim().toLowerCase();
  if (!id) return undefined;
  try {
    return `tracker:${new URL(ticketUrl).host.toLowerCase()}/${id}`;
  } catch {
    return undefined;
  }
}

/** Who holds a tracker account now, when anyone does. */
export async function trackerHolder(db: Db, orgId: string, address: string): Promise<{ userId: string; pending: boolean; disabled: boolean } | undefined> {
  const row = await db.query<{ user_id: string; pending: boolean; disabled: boolean }>(
    'select a.user_id, u.pending_since is not null as pending, u.disabled_at is not null as disabled from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and a.address = $2',
    [orgId, address],
  );
  return row[0] ? { userId: row[0].user_id, pending: row[0].pending, disabled: row[0].disabled } : undefined;
}

/**
 * A pending person for a tracker account nobody holds, shown by the name the
 * tracker gives and known by their email too when it is given and free;
 * answers their id, or the id of whoever made them first. Call inside a transaction.
 */
export async function pendingTrackerPerson(tx: Db, orgId: string, who: { readonly address: string; readonly email?: string | undefined; readonly name?: string | undefined }): Promise<string> {
  const email = normalAddress(who.email);
  const free = email && !(await holdersOf(tx, orgId, [email])).size ? email : undefined;
  const id = randomId();
  const made = await tx.query<{ id: string }>(
    'insert into users (id, org_id, subject, email, display_name, pending_since) values ($1, $2, $3, $4, $5, now()) on conflict (org_id, subject) do nothing returning id',
    [id, orgId, `pending:${who.address}`, free ?? null, who.name?.trim() || null],
  );
  if (!made.length) return (await tx.query<{ id: string }>('select id from users where org_id = $1 and subject = $2', [orgId, `pending:${who.address}`]))[0]!.id;
  for (const address of [who.address, ...(free ? [free] : [])]) await tx.query("insert into person_addresses (org_id, address, user_id, source) values ($1, $2, $3, 'tracker') on conflict do nothing", [orgId, address, id]);
  return id;
}

/** The person an address names, for a system that vouches for it: one the hub has not met becomes a pending person, as a tracker's people do. An address that does not read names nobody. */
export async function personVouched(db: Db, orgId: string, raw: string | null | undefined): Promise<{ readonly userId: string; readonly disabled: boolean } | undefined> {
  const email = normalAddress(raw);
  if (!email) return undefined;
  const held = (await holdersOf(db, orgId, [email])).get(email);
  return held ?? { userId: await db.transaction((tx) => pendingTrackerPerson(tx, orgId, { address: email, email })), disabled: false };
}

/**
 * Someone outside the organization who wrote to one of its people or spaces
 * (VAN-3224): whoever holds the address, else a pending person marked
 * outside, under the name the mail gave. They hear by mail, they are on no
 * list of the organization's people, and signing in ends the mark.
 */
export async function outsidePerson(db: Db, orgId: string, address: string, name?: string): Promise<{ readonly userId: string; readonly disabled: boolean } | undefined> {
  const email = normalAddress(address);
  if (!email) return undefined;
  const held = (await holdersOf(db, orgId, [email])).get(email);
  if (held) return held;
  return db.transaction(async (tx) => {
    const userId = await pendingTrackerPerson(tx, orgId, { address: email, email, name });
    await tx.query('update users set outside = true where id = $1 and pending_since is not null', [userId]);
    return { userId, disabled: false };
  });
}

/** Each person by id as a page names them: their address, else their name, else their sign-in subject; one of another organization is read with the request's other asks (VAN-3123). */
export async function personLabels(db: Db, ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const want = ids.filter((x): x is string => !!x);
  const org = requestOrg();
  const held = org ? await people(db, org) : undefined;
  const out = new Map<string, string>();
  for (const id of want) {
    const u = held?.byId.get(id);
    if (u) out.set(id, labelOf(u, false));
  }
  const rest = want.filter((id) => !out.has(id));
  if (rest.length) for (const [id, label] of await byIds('user-label', rest, ['users'], async (some) => new Map((await db.query<{ id: string; label: string }>('select id, coalesce(email, display_name, subject) as label from users where id = any($1::text[])', [[...some]])).map((r) => [r.id, r.label])))) out.set(id, label);
  return out;
}
