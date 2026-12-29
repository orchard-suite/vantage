/**
 * What an item's run holds for its person inside its own conversation
 * (ORC-0069 point 6): each act that waits for their Send, and what Sprout
 * stopped to ask. The item draws them on its card, so its page and the
 * panel in the chat that started it take the same Send and the same answer,
 * by the run's own conversation. Read from the conversation each time and
 * kept nowhere else. Only its own person is answered: a run's words are
 * theirs (VAN-5029).
 */
import type { Db } from '../db/db.ts';
import { inHand } from './chat-step.ts';
import type { Ask } from './contract.ts';
import type { HeldAct } from './held-shape.ts';

export interface RunWaits {
  /** The run's conversation, which takes the answer. */
  readonly conversation: string;
  readonly sends: readonly { readonly id: string; readonly body: HeldAct }[];
  readonly ask?: { readonly id: string; readonly body: Ask };
}

/** What each of these items' newest run of this person's holds for them; an item whose run holds nothing has no entry. */
export async function runsWait(db: Db, o: { readonly orgId: string; readonly userId: string }, itemIds: readonly string[]): Promise<Map<string, RunWaits>> {
  if (!itemIds.length) return new Map();
  const rows = await db.query<{ item_id: string; id: string; sends: RunWaits['sends'] | null; ask: RunWaits['ask'] | null }>(
    `select distinct on (c.item_id) c.item_id, c.id, s.sends, q.ask
       from sprout_conversations c
       left join lateral (
         select jsonb_agg(jsonb_build_object('id', a.id, 'body', h.body) order by a.created_at) as sends
           from sprout_acts a
           cross join lateral (select e.body -> 'body' as body from sprout_events e where e.conversation_id = a.conversation_id and e.body ->> 'kind' = 'act.held' and e.body ->> 'act' = a.id limit 1) h
          where a.conversation_id = c.id and a.state = 'waiting') s on true
       left join lateral (
         select jsonb_build_object('id', e.body ->> 'ask', 'body', e.body -> 'body') as ask from sprout_events e
          where c.state = 'waiting' and e.conversation_id = c.id and e.body ->> 'kind' = 'ask'
            and not exists (select 1 from sprout_events d where d.conversation_id = c.id and d.body ->> 'kind' = 'ask.answered' and d.body ->> 'ask' = e.body ->> 'ask')
          order by e.seq limit 1) q on true
      where c.org_id = $1 and c.user_id = $2 and c.item_id = any($3::text[]) and c.works = 'start' and c.job_run is null and ${inHand()}
      order by c.item_id, c.created_at desc`,
    [o.orgId, o.userId, [...new Set(itemIds)]],
  );
  return new Map(rows.flatMap((r) => (r.sends || r.ask ? [[r.item_id, { conversation: r.id, sends: r.sends ?? [], ...(r.ask ? { ask: r.ask } : {}) }] as const] : [])));
}
