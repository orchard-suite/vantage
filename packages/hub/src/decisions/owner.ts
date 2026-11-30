/**
 * Who owns a record (VAN-3073). A record belongs to the scope of its
 * registry's workspace, and its owner is that scope's authority: the
 * person the hub resolves the scope's steward to, following a steward that
 * names another scope (a program's team, say), a pending person included.
 * A workspace with no scope, or a steward that is no person, gives none.
 * A record names its owner by an address of theirs, the way the tree and
 * every other owner on the hub name a person (VAN-3024).
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { addressesOf, normalAddress, personByAddress } from '../auth/people.ts';
import { stewardOf } from '../tracking/owner.ts';

/** The owner scope of a workspace; null when it belongs to the whole estate. */
export async function workspaceScope(db: Db, workspaceId: string): Promise<string | null> {
  return (await maybe<{ scope: string | null }>(db, 'select scope from workspaces where id = $1', [workspaceId]))?.scope ?? null;
}

/** The person who holds a scope's authority, by an address of theirs; null when the scope's steward is no person. */
export async function scopeOwner(db: Db, orgId: string, scope: string | null): Promise<string | null> {
  const steward = scope ? await stewardOf(db, orgId, scope) : null;
  return steward?.kind === 'user' ? await addressOfUser(db, steward.id) : null;
}

/** A record's owner as it keeps it: an address, lower-cased with no `person:`, or the name as written when it is none. */
export const ownerName = (raw: string): string => normalAddress(raw) ?? raw.trim();

/** The person a name means on this hub: any address of theirs, else the name the hub shows for them, ignoring case. */
export async function personNamed(db: Db, orgId: string, name: string): Promise<string | undefined> {
  const byAddress = await personByAddress(db, orgId, name);
  if (byAddress) return byAddress;
  return (await maybe<{ id: string }>(db, 'select id from users where org_id = $1 and disabled_at is null and lower(coalesce(display_name, subject)) = $2 limit 1', [orgId, name.trim().toLowerCase()]))?.id;
}

/** How a person is named on a record: the first address the hub learned for them, else their email, else the name it shows. */
async function addressOfUser(db: Db, userId: string): Promise<string | null> {
  const [first] = await addressesOf(db, userId);
  return first ?? (await writerName(db, userId));
}

/** How a person is named on a record they wrote: their email, else the name the hub shows for them. */
export async function writerName(db: Db, userId: string): Promise<string | null> {
  return (await maybe<{ label: string | null }>(db, 'select coalesce(email, display_name, subject) as label from users where id = $1', [userId]))?.label ?? null;
}
