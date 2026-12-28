-- locks: item_rows, runs, agents, standing_delegations
-- What the Agents page says of an agent that no row said before: when one
-- that comes through the company sign-in last called (it holds no token
-- here to read that from), the agent template it signs in as (empty once
-- the catalog was read and names none), and that its person looked at it
-- and keeps it, so the page never offers to remove it again.
alter table agents
  add column last_used_at timestamptz,
  add column template text,
  add column kept_at timestamptz;

-- An agent of the company sign-in that called twice at once the first time
-- was made twice. The oldest stays, as the sign-in already picks it: it
-- takes the runs, the held and handed items, and the standing delegations
-- of the others. Their rows stay, disconnected, so history still names them.
create temporary table doubled on commit drop as
  select id, first from (
    select a.id, first_value(a.id) over (partition by a.org_id, a.user_id, a.client order by a.created_at, a.id) as first
      from agents a
     where a.revoked_at is null and a.client not in ('token', 'device', 'unknown') and a.client not like 'token:%'
       and not exists (select 1 from tokens t where t.agent_id = a.id) and not exists (select 1 from oauth_grants g where g.agent_id = a.id)
       and a.host is null) x
   where id <> first;
update runs r set agent_id = d.first from doubled d where r.agent_id = d.id;
update item_rows i set claim_agent = d.first from doubled d where i.claim_agent = d.id;
update item_rows i set delegated_agent = d.first from doubled d where i.delegated_agent = d.id;
update item_rows i set resume_agent = d.first from doubled d where i.resume_agent = d.id;
update standing_delegations s set agent_id = d.first from doubled d where s.agent_id = d.id;
update agents a set revoked_at = now() from doubled d where a.id = d.id;

-- Its last run is the last call the hub can still know of.
update agents a set last_used_at = r.at
  from (select agent_id, max(last_at) as at from runs where agent_id is not null group by agent_id) r
 where r.agent_id = a.id and a.revoked_at is null
   and not exists (select 1 from tokens t where t.agent_id = a.id) and not exists (select 1 from oauth_grants g where g.agent_id = a.id);
analyze agents;
