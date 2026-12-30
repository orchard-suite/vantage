/**
 * The builders a chat started (ORC-0069), for the chat's Lineage: each item
 * its person started from a card in it, however long ago, how the item
 * stands, and how long its builder worked. How it stands is worked out by
 * the chat's own line in the list (started-work.ts), so the two never
 * disagree. Kept nowhere.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { reachOf, visibleWhere } from '../tracking/access.ts';
import { itemHref } from '../web/item-href.ts';
import type { ChatBuilder } from './mark-shape.ts';
import { standsOf, type StandRow } from './started-work.ts';

/** The newest a Lineage names. */
const MOST = 60;

interface BuilderRow extends StandRow {
  readonly title: string;
  readonly slug: string;
  readonly parked: boolean;
  readonly chat: string | null;
  readonly worked: string | null;
  readonly turn_at: Date | null;
}

const read = (visible: string): string => `select i.id, i.key, i.title, w.slug, i.class = 'done' as over, i.class = 'parked' as parked, i.state_since, b.id as chat, t.worked, case when b.state = 'working' and t.began > coalesce(t.ended, '-infinity') then t.began end as turn_at
  from (select item_id, max(created_at) as at from sprout_offers where conversation_id = $1 and item_id is not null group by item_id order by 2 desc limit ${MOST}) o
  join item_rows i on i.id = o.item_id and i.discarded is null join workspaces w on w.id = i.workspace_id
  left join lateral (select c.id, c.state from sprout_conversations c where c.item_id = i.id and c.user_id = $2 and c.works = 'start' order by c.created_at desc limit 1) b on true
  left join lateral (
    select sum((e.body ->> 'ms')::bigint) filter (where e.body ->> 'kind' = 'turn.ended') as worked, max(e.at) filter (where e.body ->> 'kind' = 'turn.started') as began, max(e.at) filter (where e.body ->> 'kind' = 'turn.ended') as ended
      from sprout_events e where e.conversation_id = b.id and e.body ->> 'kind' in ('turn.started', 'turn.ended')
  ) t on true
 where ${visible} order by o.at`;

/** The builders this chat of the reader's started, in the order they were started: each item they may still see. */
export async function buildersOf(ctx: AppContext, p: Principal, conversationId: string): Promise<ChatBuilder[]> {
  const visible = visibleWhere(await reachOf(ctx, p), 3);
  const rows = await ctx.db.query<BuilderRow>(read(visible.sql), [conversationId, p.userId, ...visible.params]);
  if (!rows.length) return [];
  const standOf = await standsOf(ctx, p, rows.filter((r) => !r.parked));
  return rows.map((r) => ({
    key: r.key,
    title: r.title,
    href: itemHref(r.slug, r.key),
    ...((r.parked ? undefined : standOf(r)) ?? { stand: r.parked ? ('aside' as const) : ('paused' as const), at: r.state_since.toISOString() }),
    ...(r.chat ? { chat: r.chat } : {}),
    ...(r.worked !== null ? { worked: Number(r.worked) } : {}),
    ...(r.turn_at ? { turnAt: r.turn_at.toISOString() } : {}),
  }));
}
