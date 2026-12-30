/**
 * Everything the hub knows was spent on AI, once each: agents' runs by
 * what they did (tracking/spend-place.ts), people's chats with Sprout and
 * the small helpers, which are talking, and what the estate's AI gateway
 * counted for a person that no agent of theirs reported
 * (gateway-spend.ts). A Sprout chat on its person's own computer reports
 * as a run too, and is read from its turns alone. Jobs have a room of
 * their own and are not here.
 *
 * Beside a gateway, only what was paid by the token counts: a
 * subscription's use never went through it, and is not the estate's spend
 * (ORC-4016). With no gateway, everything reported counts.
 */

/** SQL: a report (`x`) counts as the estate's spend. */
export const counted = (x: string): string => `(${x}.paid is distinct from 'subscription' or not exists (select 1 from gateway_reads g where g.org_id = ${x}.org_id))`;

/** SQL: a row for each dollar's report, with when, whose (`who` is their address where the hub knows nobody by it), what for, the workspace that pays for building, and how it was paid. */
export const AI_SPEND = `(
  select s.org_id, s.at, r.user_id, r.user_id as who, s.run, coalesce(s.kind, 'talking') as kind, s.workspace_id, s.spent as usd, s.paid is distinct from 'subscription' as by_token
    from run_spend s join runs r on r.org_id = s.org_id and r.id = s.run
   where r.agent_id is not null and s.kind is distinct from 'chat' and ${counted('s')}
  union all
  select u.org_id, u.created_at, u.user_id, u.user_id, null, 'talking', null, u.cost_usd, true from ai_use u
  union all
  select n.org_id, n.at, n.user_id, n.who, null, 'unreported', null, n.usd, true from gateway_unreported n)`;
