/**
 * The conversations of the items that moved (VAN-5087): a model with no
 * rows of its own, whose fold puts away each conversation whose work just
 * ended and tells the people whose conversations work those items, so the
 * marks in their lists read again. A conversation still at work then is
 * put away by the tidy pass (sprout/tidy.ts) once its turn ends.
 */
import { channelName } from '../db/db.ts';
import { settleFinished } from '../sprout/tidy.ts';
import { SPROUT_PERSON_PREFIX } from '../sprout/store.ts';
import type { Model } from './model.ts';

export const chats: Model = {
  name: 'chats',
  version: 1,
  async fold(tx, from, to) {
    const rows = await tx.query<{ id: string; user_id: string; item_id: string }>(
      'select c.id, c.user_id, c.item_id from sprout_conversations c where c.works is not null and c.item_id in (select e.item_id from item_events e where e.position > $1 and e.position <= $2)',
      [from, to],
    );
    if (!rows.length) return;
    await settleFinished(tx, [...new Set(rows.map((r) => r.item_id))]);
    for (const r of rows) await tx.notify(channelName(SPROUT_PERSON_PREFIX, r.user_id), r.id);
  },
  // It tells what happens after it starts; the tidy pass finds what ended before.
  rebuild: async () => undefined,
};
