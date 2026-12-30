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
import { CONCERNS } from './concerns.ts';
import { tellStarters } from '../sprout/on-item.ts';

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
    // A chat's line says how the work it started stands, so its person's list hears of that work's moves.
    await tellStarters(tx, (await tx.query<{ item_id: string }>('select distinct item_id from item_events where position > $1 and position <= $2', [from, to])).map((r) => r.item_id));
    log?.debug('feed.told', { from, to, kinds: kinds.size, people: people.size });
  },
  // A teller tells what happens after it starts.
  rebuild: async () => undefined,
};

/** One pass: answers how far it moved the bookmark, or 0 when another worker told that stretch or none was new. */
export const tellFeed = (db: Db, log?: Logger): Promise<number> => follow(db, teller, log);
