/**
 * A conversation whose host the hub has not heard from says so (ORC-0077
 * point 10): its person sees it waits on the machine, or on the shared
 * host, until the line carries something again.
 */
import type { AppContext } from '../context.ts';
import { HOST_AWAY_MS, SHARED_HOST, type HostKey, type Line } from './hosts.ts';
import { whose, whoseArgs } from './hosted-line.ts';
import { append } from './store.ts';
import { queueGoPass } from '../tracking/go-queue.ts';
import { servedBy } from '../proving/org.ts';

/**
 * Says, on each conversation with work for a machine the hub has not heard
 * from, that it waits on the machine: once, until the machine is back. With
 * `only`, looks at that one conversation. Answers how many it told.
 */
export async function tellAway(ctx: AppContext, only?: string): Promise<number> {
  const rows = await ctx.db.query<{ id: string; machine: string; org_id: string; locks: boolean; why: string | null }>(
    `update sprout_hosted h set away = true
       from sprout_conversations c
      where c.id = h.conversation_id and c.host is not null and not h.away ${only === undefined ? '' : 'and c.id = $2'}
        and (h.turn is not null or exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken')))
        and not exists (select 1 from sprout_hosts s where s.user_id = c.user_id and s.machine = c.host and s.seen_at >= now() - make_interval(secs => $1::double precision / 1000))
        and not exists (select 1 from sprout_shared_hosts g where c.host = '${SHARED_HOST}' and ${servedBy('c.org_id', 'g.org_id')} and g.seen_at >= now() - make_interval(secs => $1::double precision / 1000))
      returning c.id, c.host as machine, c.org_id, (c.works = 'refresh' or c.job_run is not null) as locks,
        (select s.behind from sprout_hosts s where s.user_id = c.user_id and s.machine = c.host) as why`,
    only === undefined ? [HOST_AWAY_MS] : [HOST_AWAY_MS, only],
  );
  for (const r of rows) await append(ctx.db, r.id, [{ kind: 'host', machine: r.machine, waits: true, ...(r.why ? { why: r.why } : {}) }]);
  // An agent of the hub's on a machine gone quiet locks nothing, so a start its lock held goes on (tracking/lock.ts).
  for (const orgId of new Set(rows.filter((r) => r.locks).map((r) => r.org_id))) await queueGoPass(ctx.db, orgId);
  return rows.length;
}

/** A machine's line says why the machine takes no conversation, though it is awake: kept, and told once to each conversation that waits on it. */
export async function hostBehind(ctx: AppContext, key: HostKey, why: string): Promise<void> {
  const told = await ctx.db.query('update sprout_hosts set behind = $4 where org_id = $1 and user_id = $2 and machine = $3 and behind is distinct from $4 returning machine', [key.orgId, key.userId, key.machine, why]);
  if (!told.length) return;
  ctx.log.warn('sprout.host.behind', { userId: key.userId, machine: key.machine, why });
  const waiting = await ctx.db.query<{ id: string }>('select c.id from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id where c.org_id = $1 and c.user_id = $2 and c.host = $3 and h.away', [key.orgId, key.userId, key.machine]);
  for (const { id } of waiting) await append(ctx.db, id, [{ kind: 'host', machine: key.machine, waits: true, why }]);
}

/** The machine's line carried something the hub kept: it is here, and each conversation that said it waits on the machine says it no longer does. */
export async function hostHere(ctx: AppContext, key: Line): Promise<void> {
  if (key.userId === undefined) await ctx.db.query('insert into sprout_shared_hosts (org_id, seen_at) values ($1, now()) on conflict (org_id) do update set seen_at = now()', [key.orgId]);
  else await ctx.db.query('update sprout_hosts set seen_at = now() where org_id = $1 and user_id = $2 and machine = $3', [key.orgId, key.userId, key.machine]);
  const back = await ctx.db.query<{ id: string }>(
    `update sprout_hosted h set away = false from sprout_conversations c where c.id = h.conversation_id and ${whose(key, 1, 'c')} and h.away returning c.id`,
    whoseArgs(key),
  );
  for (const b of back) await append(ctx.db, b.id, [{ kind: 'host', machine: key.machine, waits: false }]);
}
