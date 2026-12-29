/**
 * The most of something at once in a day: chats open on the shared host,
 * people waiting for a place there, and how much of the model's own limit
 * was used, as whole percents. Looked at each minute, and kept as the
 * day's highest.
 */
import type { AppContext } from '../../context.ts';
import { dayOf } from '../../day.ts';
import type { Db } from '../../db/db.ts';
import { SHARED_HOST } from '../hosts.ts';

export type Peak = 'open' | 'waiting' | 'model-limit';

export async function keepPeak(db: Db, orgId: string, peak: Peak, n: number): Promise<void> {
  await db.query("insert into sprout_day_counts (org_id, day, what, key, n) values ($1, $2, 'peak', $3, $4) on conflict (org_id, day, what, key) do update set n = greatest(sprout_day_counts.n, excluded.n) where sprout_day_counts.n < excluded.n", [orgId, dayOf(), peak, n]);
}

/** What goes on in an organization at this moment. */
export interface Now {
  /** Chats open on the shared host, jobs' among them. */
  readonly open: number;
  /** Answers being written. */
  readonly answering: number;
  /** People whose message waits for a place, and how long the longest has waited, in seconds. */
  readonly waiting: number;
  readonly longest: number;
}

export async function nowOf(db: Db, orgId?: string): Promise<Map<string, Now>> {
  const rows = await db.query<Now & { org_id: string }>(
    `select c.org_id, count(*) filter (where h.state = 'open' and c.host = '${SHARED_HOST}')::int as open, count(*) filter (where h.turn is not null)::int as answering,
            count(distinct c.user_id) filter (where w.told_at is not null)::int as waiting, coalesce(extract(epoch from now() - min(w.told_at)), 0)::int as longest
       from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
       left join lateral (select min(q.told_at) as told_at from sprout_queue q where q.conversation_id = c.id and q.state = 'queued' and q.told_at is not null) w on true
      where (h.state <> 'closed' or h.turn is not null or w.told_at is not null) and ($1::text is null or c.org_id = $1) group by c.org_id`,
    [orgId ?? null],
  );
  return new Map(rows.map((r) => [r.org_id, r]));
}

export async function keepPeaks(ctx: AppContext): Promise<Map<string, Now>> {
  const now = await nowOf(ctx.db);
  for (const [org, n] of now) {
    if (n.open) await keepPeak(ctx.db, org, 'open', n.open);
    if (n.waiting) await keepPeak(ctx.db, org, 'waiting', n.waiting);
  }
  return now;
}
