/**
 * Tells the hub's processes what the item feed added (VAN-3120): no item
 * write sends a notice. A teller reads the feed from its bookmark up to the
 * oldest write still open, and tells each kind and each person those
 * events concern once, however many events it read. It is a read model
 * (models/model.ts) whose fold is the telling, so one worker tells each
 * stretch of the feed, and the rest stand by.
 */
import type { Db } from '../db/db.ts';
import { channelName } from '../db/db.ts';
import type { Logger } from '../log.ts';
import { follow, type Model } from '../models/model.ts';
import { KIND_CHANNEL_PREFIX, PERSON_CHANNEL_PREFIX } from './store.ts';


/**
 * The people an event concerns: those its item names, holds, watches, or
 * is claimed by, the person a claim or a release names, and whoever held
 * the claim it took over.
 */
export const CONCERNS = `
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

/** The teller as a read model with no rows of its own: its fold is the telling, and built again it starts at the feed's end. */
export const teller: Model = {
  name: 'notices',
  version: 0,
  async fold(tx, from, to, log) {
    const rows = await tx.query<{ kind_id: string; user_id: string | null }>(CONCERNS, [from, to]);
    const kinds = new Set(rows.map((r) => r.kind_id));
    const people = new Set(rows.flatMap((r) => (r.user_id ? [r.user_id] : [])));
    // Says only that something moved, never what: each page reads again as its own reader.
    for (const k of kinds) await tx.notify(channelName(KIND_CHANNEL_PREFIX, k), '{"items":true}');
    for (const u of people) await tx.notify(channelName(PERSON_CHANNEL_PREFIX, u), '{"items":true}');
    log?.debug('feed.told', { from, to, kinds: kinds.size, people: people.size });
  },
  // A teller tells what happens after it starts.
  rebuild: async () => undefined,
};

/** One pass: answers how far it moved the bookmark, or 0 when another worker told that stretch or none was new. */
export const tellFeed = (db: Db, log?: Logger): Promise<number> => follow(db, teller, log);
