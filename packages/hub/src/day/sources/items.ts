/**
 * The hub's own source of a day (VAN-3157 point 4): the items a person
 * closed, read from the item events. A close counts when the person moved
 * the item into a done state, or an agent acting for them did, marked so.
 * It reads no gate, so Today draws it before the person's tools answer.
 */
import type { DaySource } from '../activity.ts';
import { itemHref } from '../../web/item-href.ts';

/** The most closes one day reads; a day past it is not a day a person reads row by row. */
const CLOSES = 200;

export const itemsSource: DaySource = {
  name: 'items',
  live: false,
  kinds: ['closed'],
  async read(ctx, p, w) {
    // Read by item (VAN-3122): the items that reached a done state in the day, then each one's last move, by whom.
    const rows = await ctx.dbRead.query<{ id: string; key: string; title: string; slug: string; at: Date; actor_kind: string }>(
      `select e.id, i.key, i.title, ws.slug, e.at, e.actor_kind
         from items i
         join workspaces ws on ws.id = i.workspace_id and ws.disabled_at is null
         join lateral (select id, at, actor_id, actor_kind from item_events where item_id = i.id and type = 'moved' order by position desc limit 1) e on true
        where i.org_id = $1 and i.state_since >= $2 and i.state_since < $3 and i.class = 'done' and e.actor_id = $4
        order by e.at limit $5`,
      [p.orgId, w.start, w.end, p.userId, CLOSES],
    );
    return {
      activity: rows.map((r) => ({ id: `closed:${r.id}`, kind: 'closed' as const, at: r.at.toISOString(), title: r.title, who: [], key: r.key, href: itemHref(r.slug, r.key), ...(r.actor_kind === 'agent' ? { byAgent: true } : {}) })),
    };
  },
};
