/**
 * A quiet conversation is made short while it is cheap to (VAN-5021 point
 * 8). Shortly before the model's cache of its session would end, the hub
 * sends it `/compact`, as a scheduled message: its agent sums the session
 * up from the cache, and the next message reads the short form. Its host
 * says at each turn's end what the session holds and how long the model
 * keeps it; one that did not say is left alone. A compaction is the hub's
 * own work: it moves no conversation in its person's list and marks none
 * unread (store.ts).
 */
import type { Db } from '../db/db.ts';
import { servedBy } from '../proving/org.ts';
import { COMPACT } from './contract.ts';
import { HOST_AWAY_MS, SHARED_HOST } from './hosts.ts';
import { enqueue } from './store.ts';

/** Tokens a session holds, at least, for a quiet compaction to pay. */
export const QUIET_FROM = 100_000;

/** The share of the cache's life after which a conversation is quiet: late enough that its person has likely left, and early enough to be read from the cache once more. */
export const QUIET_AT = 11 / 12;

/**
 * Asks every conversation that went quiet, and whose cache still lives, to
 * compact, and answers them, for the hub to wake. One is asked once: the
 * copies of the worker look one at a time, and one whose last message was
 * this one waits for its next. One that works, waits on its person, holds
 * work left running, or whose host is away is left alone.
 */
export async function compactQuiet(db: Db): Promise<string[]> {
  return db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.sprout.quiet'))");
    const rows = await tx.query<{ id: string }>(
      `select c.id from sprout_conversations c
         join sprout_hosted h on h.conversation_id = c.id
         join lateral (select e.at, e.body from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'turn.ended' order by e.seq desc limit 1) t on true
        where c.ended_at > now() - interval '1 hour' and c.state = 'done' and c.job_run is null and c.works is null and c.settled_at is null
          and h.session is not null and h.turn is null and h.held is null and not h.recall
          and t.body ->> 'outcome' = 'done' and (t.body -> 'context' ->> 'tokens')::bigint >= $1
          and now() >= t.at + make_interval(secs => (t.body -> 'context' ->> 'cacheMs')::double precision / 1000 * $2::double precision)
          and now() < t.at + make_interval(secs => (t.body -> 'context' ->> 'cacheMs')::double precision / 1000)
          and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))
          and (select e.body ->> 'text' from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'sent' order by e.seq desc limit 1) is distinct from $3
          and not exists (select 1 from sprout_events s where s.conversation_id = c.id and s.body ->> 'kind' = 'task.started'
                             and not exists (select 1 from sprout_events d where d.conversation_id = c.id and d.body ->> 'kind' = 'task.ended' and d.body ->> 'task' = s.body ->> 'task'))
          and (exists (select 1 from sprout_hosts s where s.user_id = c.user_id and s.machine = c.host and s.seen_at >= now() - make_interval(secs => $4::double precision / 1000))
            or exists (select 1 from sprout_shared_hosts g where c.host = '${SHARED_HOST}' and ${servedBy('c.org_id', 'g.org_id')} and g.seen_at >= now() - make_interval(secs => $4::double precision / 1000)))`,
      [QUIET_FROM, QUIET_AT, COMPACT, HOST_AWAY_MS],
    );
    for (const r of rows) await enqueue(tx, r.id, COMPACT, { scheduled: true });
    return rows.map((r) => r.id);
  });
}
