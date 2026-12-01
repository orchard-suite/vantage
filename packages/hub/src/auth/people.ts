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
 * their first sign-in by any of their addresses makes the row theirs.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';

/** Where the hub learned an address. */
export type AddressSource = 'sign-in' | 'scope-tree' | 'admin';

/** An address as the hub keys it: lower case, a `person:` prefix dropped; undefined when it is no address. */
export function normalAddress(raw: string | null | undefined): string | undefined {
  const a = raw?.trim().replace(/^person:/i, '').toLowerCase();
  return a && /^[^\s@:]+@[^\s@:]+$/.test(a) ? a : undefined;
}

/** The distinct addresses among these names, each normal. */
export function addressesIn(raws: readonly (string | null | undefined)[]): string[] {
  return [...new Set(raws.map(normalAddress).filter((a): a is string => a !== undefined))];
}

/** The person each address names, by normal address; a disabled person names nobody. */
export async function peopleByAddress(db: Db, orgId: string, raws: readonly string[]): Promise<Map<string, string>> {
  const want = addressesIn(raws);
  if (!want.length) return new Map();
  const rows = await db.query<{ address: string; user_id: string }>(
    'select a.address, a.user_id from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and a.address = any($2::text[]) and u.disabled_at is null',
    [orgId, want],
  );
  return new Map(rows.map((r) => [r.address, r.user_id]));
}

/** The person an address (or `person:<address>`) names, when the organization has one. */
export async function personByAddress(db: Db, orgId: string, raw: string): Promise<string | undefined> {
  const a = normalAddress(raw);
  return a ? (await peopleByAddress(db, orgId, [a])).get(a) : undefined;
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
  const want = addressesIn(names);
  if (!want.length) return new Map();
  const rows = await db.query<{ address: string; account: string }>(
    'select a.address, lower(u.email) as account from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and a.address = any($2::text[]) and u.email is not null',
    [orgId, want],
  );
  const account = new Map(rows.map((r) => [r.address, r.account]));
  return new Map(names.flatMap((n) => {
    const a = account.get(normalAddress(n) ?? '');
    return a ? [[n, a] as const] : [];
  }));
}

/**
 * The name each address's person goes by, for every address in the
 * organization whose person has a display name: what a page shows where a
 * record, an item, or a sentence names someone by an address.
 */
export async function displayNames(db: Db, orgId: string): Promise<Map<string, string>> {
  const rows = await db.query<{ address: string; name: string }>(
    "select a.address, btrim(u.display_name) as name from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and btrim(coalesce(u.display_name, '')) <> ''",
    [orgId],
  );
  return new Map(rows.filter((r) => !normalAddress(r.name)).map((r) => [r.address, r.name]));
}

/** An address inside a sentence. */
const ADDRESS_IN_TEXT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Each address in a sentence as `as` names it: "by user@example.com" reads "by Avery Example". */
export const namesIn = (text: string, as: (address: string) => string): string => text.replace(ADDRESS_IN_TEXT, (a) => as(a));

/** Who holds each of these addresses now, disabled or not, and whether they are pending. */
export async function holdersOf(db: Db, orgId: string, addresses: readonly string[]): Promise<Map<string, { userId: string; pending: boolean; disabled: boolean }>> {
  if (!addresses.length) return new Map();
  const rows = await db.query<{ address: string; user_id: string; pending: boolean; disabled: boolean }>(
    'select a.address, a.user_id, u.pending_since is not null as pending, u.disabled_at is not null as disabled from person_addresses a join users u on u.id = a.user_id where a.org_id = $1 and a.address = any($2::text[])',
    [orgId, [...addresses]],
  );
  return new Map(rows.map((r) => [r.address, { userId: r.user_id, pending: r.pending, disabled: r.disabled }]));
}

/** A pending person known by these addresses, none of which anyone holds; answers their id. Call inside a transaction. */
export async function pendingPerson(tx: Db, orgId: string, addresses: readonly string[]): Promise<string | undefined> {
  const [first, ...rest] = addressesIn(addresses);
  if (!first) return undefined;
  const id = randomId();
  const made = await tx.query<{ id: string }>('insert into users (id, org_id, subject, email, pending_since) values ($1, $2, $3, $4, now()) on conflict (org_id, subject) do nothing returning id', [id, orgId, `pending:${first}`, first]);
  if (!made.length) return undefined;
  for (const address of [first, ...rest]) await tx.query("insert into person_addresses (org_id, address, user_id, source) values ($1, $2, $3, 'scope-tree') on conflict do nothing", [orgId, address, id]);
  return id;
}
