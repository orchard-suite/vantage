/**
 * Invites: access promised to an email address. When someone with that
 * address is already on the hub the invite is a grant at once; otherwise it
 * waits, and their first sign-in with the address turns it into one.
 * An invite may name a filer (VAN-2027), who files requests and opens
 * nothing else, or a stakeholder (VAN-3155). Nothing is mailed: the inviter sends the link themselves.
 */
import { maybe, type Db } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { randomId } from '../crypto.ts';
import { personByAddress } from '../auth/people.ts';
import { addFiler, dropFiler, isFilerRole, type FilerRole } from '../filers.ts';

export interface InviteRow {
  readonly id: string;
  readonly workspace_id: string;
  readonly email: string;
  readonly role: FilerRole | 'viewer' | 'author';
  readonly invited_by: string | null;
  readonly created_at: Date;
  readonly accepted_at: Date | null;
}

export const normalEmail = (email: string): string => email.trim().toLowerCase();

/** A person in the org known by this address (VAN-3024). */
export async function userByEmail(db: Db, orgId: string, email: string): Promise<{ id: string } | undefined> {
  const id = await personByAddress(db, orgId, email);
  return id ? { id } : undefined;
}

export async function grantUser(db: Db, orgId: string, workspaceId: string, userId: string, role: InviteRow['role']): Promise<void> {
  // An invite never lowers a role someone already holds: a filer's or a stakeholder's invite adds nothing for a member, a filer's nothing for a stakeholder, and a member's grant takes a filer's place (VAN-2027).
  if (isFilerRole(role)) {
    const member = await maybe(db, "select 1 as x from grants where workspace_id = $1 and subject_kind = 'user' and subject_id = $2 union all select 1 from workspaces where id = $1 and owner_user_id = $2", [workspaceId, userId]);
    if (!member) await addFiler(db, orgId, workspaceId, 'user', userId, role);
    return;
  }
  await dropFiler(db, workspaceId, 'user', userId);
  await db.query(
    `insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id) values ($1, $2, $3, $4, 'user', $5)
     on conflict (workspace_id, subject_kind, subject_id) do update set role = case when grants.role = 'author' then 'author' else excluded.role end`,
    [randomId(), orgId, workspaceId, role, userId],
  );
}

/** Turns this user's waiting invites into grants; returns how many. Called inside the sign-in transaction. */
export async function acceptInvites(db: Db, log: Logger, orgId: string, user: { id: string; addresses: readonly string[] }): Promise<number> {
  const addresses = [...new Set(user.addresses.map(normalEmail))];
  if (!addresses.length) return 0;
  const waiting = await db.query<InviteRow>('select * from invites where org_id = $1 and accepted_at is null and email = any($2::text[])', [orgId, addresses]);
  for (const inv of waiting) {
    await grantUser(db, orgId, inv.workspace_id, user.id, inv.role);
    await db.query('update invites set accepted_at = now() where id = $1', [inv.id]);
  }
  if (waiting.length) log.info('invites.accepted', { userId: user.id, count: waiting.length });
  return waiting.length;
}
