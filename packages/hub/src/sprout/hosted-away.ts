/**
 * A conversation whose host the hub has not heard from says so (ORC-0077
 * point 10): its person sees it waits on the machine, or on the shared
 * host, until the line carries something again.
 */
import type { AppContext } from '../context.ts';
import { HOST_AWAY_MS, SHARED_HOST } from './hosts.ts';
import { append } from './store.ts';
import { queueGoPass } from '../tracking/go-check.ts';
import { servedBy } from '../proving/org.ts';

/**
 * Says, on each conversation with work for a machine the hub has not heard
 * from, that it waits on the machine: once, until the machine is back. With
 * `only`, looks at that one conversation. Answers how many it told.
 */
export async function tellAway(ctx: AppContext, only?: string): Promise<number> {
  const rows = await ctx.db.query<{ id: string; machine: string; org_id: string; locks: boolean }>(
    `update sprout_hosted h set away = true
       from sprout_conversations c
      where c.id = h.conversation_id and c.host is not null and not h.away ${only === undefined ? '' : 'and c.id = $2'}
        and (h.turn is not null or exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken')))
        and not exists (select 1 from sprout_hosts s where s.user_id = c.user_id and s.machine = c.host and s.seen_at >= now() - make_interval(secs => $1::double precision / 1000))
        and not exists (select 1 from sprout_shared_hosts g where c.host = '${SHARED_HOST}' and ${servedBy('c.org_id', 'g.org_id')} and g.seen_at >= now() - make_interval(secs => $1::double precision / 1000))
      returning c.id, c.host as machine, c.org_id, (c.works = 'refresh' or c.job_run is not null) as locks`,
    only === undefined ? [HOST_AWAY_MS] : [HOST_AWAY_MS, only],
  );
  for (const r of rows) await append(ctx.db, r.id, [{ kind: 'host', machine: r.machine, waits: true }]);
  // An agent of the hub's on a machine gone quiet locks nothing, so a start its lock held goes on (tracking/lock.ts).
  for (const orgId of new Set(rows.filter((r) => r.locks).map((r) => r.org_id))) await queueGoPass(ctx.db, orgId);
  return rows.length;
}
