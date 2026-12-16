/**
 * The hub's own source of a day (VAN-3157 point 4): the items a person
 * closed, read from the item events. A close counts when the person moved
 * the item into a done state, or an agent acting for them did, marked so.
 * It reads no gate, so Today draws it before the person's tools answer.
 */
import type { DaySource } from '../activity.ts';
import { itemHref } from '../../web/item-href.ts';
import { actorRows } from '../../models/actor-events.ts';

/** The most closes one day reads; a day past it is not a day a person reads row by row. */
const CLOSES = 200;

export const itemsSource: DaySource = {
  name: 'items',
  live: false,
  kinds: ['closed'],
  async read(ctx, p, w) {
    // The person's own moves of the day come from the kept rows, then the log by position (VAN-3122): each that is its item's last move, into a done state reached that day.
    const rows = await ctx.dbRead.query<{ id: string; key: string; title: string; slug: string; at: Date; actor_kind: string }>(
      `select e.id, i.key, i.title, ws.slug, e.at, e.actor_kind
         from (select a.position, a.at from ${actorRows('$1', '$4')} a where a.at >= $2 and a.at < $3 and a.type = 'moved') mine
         join item_events e on e.position = mine.position and e.at = mine.at
         join items i on i.id = e.item_id
         join workspaces ws on ws.id = i.workspace_id and ws.disabled_at is null
        where i.class = 'done' and i.state_since >= $2 and i.state_since < $3
          and not exists (select 1 from item_events l where l.item_id = e.item_id and l.type = 'moved' and l.position > e.position)
        order by e.at limit $5`,
      [p.orgId, w.start, w.end, p.userId, CLOSES],
    );
    return {
      activity: rows.map((r) => ({ id: `closed:${r.id}`, kind: 'closed' as const, at: r.at.toISOString(), title: r.title, who: [], key: r.key, href: itemHref(r.slug, r.key), ...(r.actor_kind === 'agent' ? { byAgent: true } : {}) })),
    };
  },
};
