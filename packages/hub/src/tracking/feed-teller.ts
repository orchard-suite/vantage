/**
 * Tells the hub's processes what the item feed added (VAN-3120): no item
 * write sends a notice. A teller reads the feed from its bookmark up to the
 * oldest write still open, and tells each kind and each person those
 * events concern once, however many events it read. Every worker runs one;
 * a bookmark moved only from where it was read lets one of them tell each
 * stretch of the feed, and the rest stand by.
 */
import type { Db } from '../db/db.ts';
import { channelName } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { feedBound } from './feed.ts';
import { KIND_CHANNEL_PREFIX, PERSON_CHANNEL_PREFIX } from './store.ts';

const TELLER = 'notices';
/** Events read in one pass; a longer stretch is told over the next passes. */
const STRETCH = 5_000;
/** How often a worker's teller reads the feed, so a page hears of a change within a second. */
export const TELL_MS = 250;

/**
 * The people an event concerns: those its item names, holds, watches, or
 * is claimed by, the person a claim or a release names, and whoever held
 * the claim it took over.
 */
const CONCERNS = `
  select e.kind_id, p.user_id
    from item_events e join item_rows i on i.id = e.item_id
    left join lateral (
      select n.subject_id as user_id from item_named n where n.item_id = e.item_id and n.subject_kind = 'user'
      union select jsonb_array_elements_text(i.holders)
      union select jsonb_array_elements_text(i.watchers)
      union select i.claim_user
      union select e.data ->> 'userId'
      union select (select c.data ->> 'userId' from item_events c where c.item_id = e.item_id and c.type = 'claimed' and c.position < e.position order by c.position desc limit 1)
             where e.type in ('claimed', 'released')
    ) p on true
   where e.position > $1 and e.position <= $2`;

/** One pass: answers how far it moved the bookmark, or 0 when another worker told that stretch or none was new. */
export async function tellFeed(db: Db, log?: Logger): Promise<number> {
  const bound = await feedBound(db);
  const mark = (await db.query<{ position: string }>('select position from feed_tellers where name = $1', [TELLER]))[0];
  // The first pass starts at the feed's end: a teller tells what happens after it starts.
  if (!mark) {
    await db.query('insert into feed_tellers (name, position) values ($1, $2) on conflict do nothing', [TELLER, bound]);
    return 0;
  }
  const from = Number(mark.position);
  const to = Math.min(bound, from + STRETCH);
  if (to <= from) return 0;
  const rows = await db.query<{ kind_id: string; user_id: string | null }>(CONCERNS, [from, to]);
  return db.transaction(async (tx) => {
    // Only the worker that moves the bookmark from where it read it tells this stretch.
    const moved = await tx.query('update feed_tellers set position = $3 where name = $1 and position = $2 returning name', [TELLER, from, to]);
    if (!moved.length) return 0;
    const kinds = new Set(rows.map((r) => r.kind_id));
    const people = new Set(rows.flatMap((r) => (r.user_id ? [r.user_id] : [])));
    // Says only that something moved, never what: each page reads again as its own reader.
    for (const k of kinds) await tx.notify(channelName(KIND_CHANNEL_PREFIX, k), '{"items":true}');
    for (const u of people) await tx.notify(channelName(PERSON_CHANNEL_PREFIX, u), '{"items":true}');
    log?.debug('feed.told', { from, to, kinds: kinds.size, people: people.size });
    return to - from;
  });
}
