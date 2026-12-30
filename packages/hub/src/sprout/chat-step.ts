/**
 * When the work a conversation was opened for is over (VAN-5087), as SQL on
 * a conversation (`c`) and its item (`i`): one rule, read by the pass that
 * tidies the list (tidy.ts), the item's own conversations (on-item.ts), and
 * the marks a person's list shows (marks.ts). A step's conversation is over
 * once its item leaves the step it was opened on, never because its turn
 * ended or Sprout went quiet. A Start's is over once its item closes. While
 * its item cannot go on, a Start's rests: the hub puts it on the shelf of its
 * person's list (`paused`), and it stays the item's own run all the while.
 */
import { HOSTED_RUN, hubSession } from '../auth/principal.ts';
import { SPROUT_AGENT } from './agent.ts';

/** How a run Sprout claims under begins: the conversation's id follows. */
export const CLAIMS = hubSession(SPROUT_AGENT.id, '');

/** The item still stands in the step the conversation was opened on. */
export const STEP_OPEN = `(c.works = 'step' and i.state = c.step and i.discarded is null)`;

/** The conversation (aliased `a`) is still at the disposal of its item: it stands in its person's list, or the hub shelved it while its item cannot go on. Its person's own settle, and the end of its work, let the item go. */
export const inHand = (a = 'c'): string => `(${a}.settled_at is null or ${a}.settled_why = 'paused')`;

/** The step or the item the conversation worked is over. */
export const OVER = `((c.works = 'step' and c.step is not null and (i.state <> c.step or i.discarded is not null)) or (c.works = 'start' and i.class not in ('not-started', 'in-progress')))`;

/** When the work was over: the item's last move out of the step, so its later moves change nothing; else when it entered the state it stands in. */
export const OVER_AT = `coalesce(case when c.works = 'step' then (select max(e.at) from item_events e where e.item_id = i.id and e.type = 'moved' and e.data ->> 'from' = c.step and e.at >= c.created_at) end, i.state_since)`;

/** Whether the run `r` is the conversation's: Sprout's own for it, the shared host's, or the session its host opened on a machine. */
export const runOfChat = (r: string): string =>
  `(${r} in ('${CLAIMS}' || c.id, '${HOSTED_RUN}' || c.id) or exists (select 1 from runs r join sprout_hosted h on h.session = coalesce(r.seat ->> 'thread', r.seat ->> 'session') where r.org_id = c.org_id and r.id = ${r} and h.conversation_id = c.id))`;

/** The ids of the open questions the conversation asked on its item, by the run each was asked under. A closed item asks nobody anything. */
export const ASKED = `(select coalesce(array_agg(q ->> 'id'), '{}') from jsonb_array_elements(case when i.class in ('done', 'parked') then '[]'::jsonb else i.questions end) q
  where exists (select 1 from item_events a where a.item_id = i.id and a.type = 'asked' and a.data ->> 'id' = q ->> 'id' and ${runOfChat('a.run')}))`;

/** It read its plan again and answered: its turn is over, and the changes it proposes since it was last spoken to wait on their person, on the plan's page (tracking/plan-refresh.ts). */
export const ANSWERED = `(c.works = 'refresh' and c.state = 'done' and exists (select 1 from items r join item_kinds k on k.id = r.kind_id join item_bodies b on b.id = r.body_id
  where r.org_id = c.org_id and k.root = 'proposal' and r.class = 'not-started' and r.updated_at > coalesce(c.sent_at, c.created_at) and b.text ~* ('refresh:[^}]*\\mplan:\\s*["'']?' || i.key || '\\M')))`;

/** Nothing runs, and nothing waits to be sent. */
export const NO_TURN = `(c.state <> 'working' and not exists (select 1 from sprout_queue q where q.conversation_id = c.id and q.state in ('queued', 'taken')))`;

/** Nothing is owed either way: no question of Sprout's waits on an answer, in the conversation or on the item. */
export const NOTHING_OWED = `(c.state <> 'waiting' and cardinality(${ASKED}) = 0)`;
