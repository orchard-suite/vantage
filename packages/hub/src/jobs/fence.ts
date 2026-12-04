/**
 * A job's fence (VAN-2024): where its runs may write. A template that
 * says `fence: own` writes only in its person's own space and their
 * restricted area, whatever else its person may write. The install keeps
 * the fence, and the workspace check every write calls reads it by the
 * run's fire, so no prompt steps around it.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { forbidden } from '../http.ts';

export const OWN = 'own';
export type Fence = typeof OWN;

/** What the fence reads of the workspace a run would write. */
interface Place {
  readonly slug: string;
  readonly kind: string;
  readonly area_of: string | null;
  readonly owner_user_id: string | null;
}

/** Refuses a fenced job's write outside its person's own space and area. */
export async function jobFence(db: Db, p: Pick<Principal, 'orgId' | 'run' | 'userId'>, ws: Place): Promise<void> {
  if (!p.run) return;
  const fire = await maybe<{ fence: Fence | null; template: string; person: string | null }>(db, 'select i.fence, i.template, f.person from job_fires f join job_installs i on i.id = f.install_id where f.org_id = $1 and f.run = $2', [p.orgId, p.run]);
  if (fire?.fence !== OWN) return;
  const own = (ws.kind === 'personal' || ws.area_of !== null) && ws.owner_user_id === (fire.person ?? p.userId);
  if (!own) throw forbidden(`${fire.template} writes only in its person's own space and their restricted area; ${ws.slug} is neither`);
}
