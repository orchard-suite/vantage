/** The person the worker acts for on their files (VAN-5028): their own tools and their own reach here, and no session of theirs. */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { memberTeams, userById } from '../auth/identity.ts';

/** A person as the worker acts for them; none once they left the organization. */
export async function asPerson(db: Db, orgId: string, userId: string): Promise<Principal | undefined> {
  const user = await userById(db, userId);
  if (!user || user.disabled_at || user.org_id !== orgId) return undefined;
  return { userId: user.id, orgId, subject: user.subject, ...(user.system_role ? { system: user.system_role } : {}), ...(user.is_reader ? { reader: true as const } : {}), teamIds: await memberTeams(db, user.id, orgId), surface: 'worker', via: 'none' };
}
