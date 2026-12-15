/**
 * A quiet conversation is made short while it is cheap to (VAN-5042 point
 * 8). Shortly before the model's cache of it would end, the hub sends it
 * `/compact`, as a scheduled message that waits behind anything a person
 * sent: Claude Code then sums it up from the cache, and the next message
 * reads the short form. Only a conversation whose last turn read enough to
 * be worth it is asked; the ceiling at `COMPACT_AT` tokens is Claude Code's
 * own (engine.ts).
 */
import type { Config } from '../config.ts';
import type { Db } from '../db/db.ts';
import { enqueue } from './store.ts';

/** What the hub sends a conversation to compact it. */
export const COMPACT = '/compact';

/** Tokens a conversation's last turn read, at least, for a quiet compaction to pay. */
export const QUIET_FROM = 50_000;

/** How long the model keeps a conversation's cache. */
const CACHE_MS: Record<Config['SPROUT_CACHE'], number> = { '1h': 3_600_000, '5m': 300_000 };

/** When, after its last turn, a quiet conversation is compacted: eleven twelfths of the cache's life, so it reads the cache once more. */
export const quietAfter = (cache: Config['SPROUT_CACHE']): number => (CACHE_MS[cache] * 11) / 12;

/**
 * Asks every conversation that went quiet `after` ago, and whose cache
 * still lives, to compact. Each is asked once: the mark is taken in the
 * same statement that picks it, so two copies of the engine never both ask,
 * and one whose last message was the hub's own waits for its person's next.
 * Answers the conversations it asked.
 */
export async function compactQuiet(db: Db, cache: Config['SPROUT_CACHE'], now: Date = new Date()): Promise<string[]> {
  const after = quietAfter(cache);
  const rows = await db.query<{ id: string }>(
    `update sprout_conversations c set quiet_at = $3
      where c.state = 'done' and c.ended_at is not null and c.host is null
        and c.ended_at <= $3::timestamptz - ($1::text || ' milliseconds')::interval
        and c.ended_at > $3::timestamptz - ($2::text || ' milliseconds')::interval
        and (c.quiet_at is null or c.quiet_at < c.ended_at)
        and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken'))
        and (select e.body ->> 'hub' from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'sent' order by e.seq desc limit 1) is null
        and (select coalesce((e.body -> 'tokens' ->> 'input')::bigint, 0) + coalesce((e.body -> 'tokens' ->> 'cacheRead')::bigint, 0) + coalesce((e.body -> 'tokens' ->> 'cacheWrite')::bigint, 0)
               from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'turn.ended' order by e.seq desc limit 1) >= $4
      returning c.id`,
    [String(Math.round(after)), String(CACHE_MS[cache]), now, QUIET_FROM],
  );
  for (const r of rows) await enqueue(db, r.id, COMPACT, { scheduled: true });
  return rows.map((r) => r.id);
}
