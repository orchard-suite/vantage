/**
 * The workspaces a person belongs to: those they own or were shared, by
 * name, by team, or with the whole organization. A live template installed
 * in one covers them (ORC-0067). An admin's reach over every workspace is
 * no membership, so it gives no tools.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { memberTeams, userById } from '../auth/identity.ts';
import { memberWorkspaces, type AccessibleWorkspace } from '../authz.ts';

export async function memberOf(db: Db, orgId: string, userId: string): Promise<AccessibleWorkspace[]> {
  const user = await userById(db, userId);
  if (!user || user.org_id !== orgId || user.disabled_at) return [];
  const p: Principal = { userId: user.id, orgId, subject: user.subject, ...(user.system_role ? { system: user.system_role } : {}), teamIds: await memberTeams(db, user.id, orgId), surface: 'system', via: 'none' };
  return memberWorkspaces(db, p);
}

/** Whether the person who signs in at an address belongs to a workspace. */
export async function belongs(db: Db, orgId: string, address: string, workspaceId: string): Promise<boolean> {
  const user = (await db.query<{ id: string }>('select id from users where org_id = $1 and lower(email) = $2 and disabled_at is null', [orgId, address.trim().toLowerCase()]))[0];
  return user ? (await memberOf(db, orgId, user.id)).some((w) => w.id === workspaceId) : false;
}
