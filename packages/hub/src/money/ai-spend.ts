/**
 * Everything the hub knows was spent on AI, once each: agents' runs by
 * what they did (tracking/spend-place.ts), and people's chats with Sprout
 * and the small helpers, which are talking. A Sprout chat on its person's
 * own computer reports as a run too, and is read from its turns alone.
 * Jobs have a room of their own and are not here.
 */

/** SQL: a row for each dollar's report, with when, whose, what for, the workspace that pays for building, and how it was paid. */
export const AI_SPEND = `(
  select s.org_id, s.at, r.user_id, s.run, coalesce(s.kind, 'talking') as kind, s.workspace_id, s.spent as usd, s.paid is distinct from 'subscription' as by_token
    from run_spend s join runs r on r.org_id = s.org_id and r.id = s.run
   where r.agent_id is not null and s.kind is distinct from 'chat'
  union all
  select u.org_id, u.created_at, u.user_id, null, 'talking', null, u.cost_usd, true from ai_use u)`;
