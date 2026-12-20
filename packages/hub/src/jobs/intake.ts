/**
 * Requests filed on another hub for this space (VAN-3213). A `vantage-hub`
 * connector with `intake` reads the open requests there meant for its
 * space that no item here names yet; the hub keeps exactly that read,
 * each request with its text, and a workspace job on `{on: 'intake'}`
 * writes the work each becomes. The job fires on what the read found,
 * never on a clock (ORC-4007): one pass after each read fires each install
 * once with the requests no item here answers and no run was handed in
 * the last day, so a run that wrote nothing hands its requests on again
 * the next day, and one that wrote the work never sees them again.
 */
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { isOn, liveInstalls, type Install } from './install.ts';
import { fireInstall, type Fired } from './fire.ts';
import { jobRunner } from './runner.ts';
import type { Taken } from './intake-queue.ts';

/** How long a request handed to a run waits before a pass hands it again, while no item answers it. */
export const INTAKE_AGAIN_HOURS = 24;
/** The most requests one fire hands a run; the rest come with the next pass. */
export const INTAKE_PER_RUN = 10;

/** A request waiting here, as a run reads it: the ticket is what the work it becomes links came-from. */
export interface Waiting extends Taken {
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly asker: string | null;
  readonly text: string;
  readonly ticket: string;
}

/** No item in the space answers it: none names its ticket, and none keeps its key as its ref. */
const UNANSWERED = `not exists (select 1 from item_links l join items it on it.id = l.item_id where it.org_id = h.org_id and l.target = 'ticket:' || s.id || ':' || h.key)
  and not exists (select 1 from items it where it.org_id = h.org_id and it.workspace_id = s.workspace_id and it.ref = h.key)`;

/** The requests a space takes in that no item there answers yet, oldest first. */
export async function waitingIn(db: Db, orgId: string, workspaceId: string): Promise<Waiting[]> {
  return db.query<Waiting>(
    `select s.slug as connector, h.key, h.title, h.url, h.state, h.asker, h.text, 'ticket:' || s.slug || '#' || h.key as ticket
       from hub_intake h join sources s on s.id = h.source_id
      where h.org_id = $1 and s.workspace_id = $2 and ${UNANSWERED}
      order by h.first_seen, h.key`,
    [orgId, workspaceId],
  );
}

/** The requests an install has not been handed in the last day, of those its space waits on. */
async function toHand(ctx: AppContext, i: Install): Promise<Taken[]> {
  return ctx.db.query<Taken>(
    `select s.slug as connector, h.key from hub_intake h join sources s on s.id = h.source_id
      where h.org_id = $1 and s.workspace_id = $2 and ${UNANSWERED}
        and not exists (select 1 from job_fires f where f.install_id = $3 and f.at > now() - make_interval(hours => $4)
                        and f.cause -> 'intake' -> 'requests' @> jsonb_build_array(jsonb_build_object('connector', s.slug, 'key', h.key)))
      order by h.first_seen, h.key limit ${INTAKE_PER_RUN}`,
    [i.orgId, i.workspaceId, i.id, INTAKE_AGAIN_HOURS],
  );
}

/** One pass: each install on intake fires once with the requests it has not been handed in the last day. */
export async function intakePass(ctx: AppContext, orgId: string, now = new Date()): Promise<Fired[]> {
  if (!jobRunner(ctx.config)) return [];
  const installs = (await liveInstalls(ctx.db, orgId)).filter((i) => i.trigger.on === 'intake' && isOn(i));
  const out: Fired[] = [];
  for (const i of installs) {
    const requests = await toHand(ctx, i);
    if (!requests.length) continue;
    const digest = createHash('sha256').update(JSON.stringify(requests)).update(now.toISOString().slice(0, 10)).digest('hex').slice(0, 16);
    out.push(await fireInstall(ctx, i, null, { intake: { requests } }, `intake:${i.id}:${digest}`, now));
  }
  ctx.log.info('jobs.intake.pass', { installs: installs.length, fired: out.filter((f) => f.run && !f.held).length, held: out.filter((f) => f.held).length });
  return out;
}
