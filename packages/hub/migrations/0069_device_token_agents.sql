-- A device-flow token always names its agent (VAN-3074). Tokens the bridge
-- signed in before agents existed (VAN-2009) name none, so every session on
-- such a machine acted as its person. The bridge names its device token
-- "vantage on <host>"; each such personal token with no agent gets one,
-- the agent the device flow would have made: client vantage, on that host.
with lost as (
  select t.id as token_id, t.org_id, t.user_id, substring(t.name from '^vantage on (.+)$') as host,
         'agt_' || substr(md5(t.id || clock_timestamp()::text), 1, 16) as agent_id
    from tokens t
   where t.kind = 'personal' and t.agent_id is null and t.revoked_at is null
     and t.name ~ '^vantage on .+$'
), made as (
  insert into agents (id, org_id, user_id, name, client, host)
  select agent_id, org_id, user_id, 'vantage', 'vantage', host from lost
  returning id
)
update tokens t set agent_id = l.agent_id
  from lost l
 where t.id = l.token_id and exists (select 1 from made m where m.id = l.agent_id);
