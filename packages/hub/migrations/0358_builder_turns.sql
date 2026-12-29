-- A builder's turns on the shared host spend what the house and its person
-- may spend on agents, never its person's allowance for chats (VAN-3200).
-- Each names its run from now on, as a job's does, so sprout_turns leaves it
-- out, and its run keeps a report of what it spent so far. The turns kept
-- before are named, and their reports made, each at the time its turn ended.
update sprout_turn_rows t set run = 'conversation:' || t.conversation_id
  from sprout_conversation_rows c
 where c.id = t.conversation_id and c.works = 'start' and t.run is null;
insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events)
select t.org_id, t.run, min(t.user_id), 'sprout', min(t.created_at), max(t.created_at), 0
  from sprout_turn_rows t where t.run like 'conversation:%'
 group by t.org_id, t.run
on conflict (org_id, id) do update set agent_id = coalesce(runs.agent_id, excluded.agent_id);
insert into run_spend (org_id, run, at, usage, tokens, usd, paid)
select e.org_id, e.run, e.at, s.usage, s.tokens, s.usd, 'tokens'
  from (select distinct org_id, run, created_at as at from sprout_turn_rows where run like 'conversation:%') e
 cross join lateral (
   select jsonb_agg(jsonb_build_object('model', m.model, 'input', m.input, 'cacheWrite', m.cache_write, 'cacheRead', m.cache_read, 'output', m.output)) as usage,
          sum(m.input + m.cache_write + m.cache_read + m.output) as tokens, sum(m.usd) as usd
     from (select model, sum(input_tokens) as input, sum(cache_write_tokens) as cache_write, sum(cache_read_tokens) as cache_read, sum(output_tokens) as output, sum(cost_usd) as usd
             from sprout_turn_rows b where b.org_id = e.org_id and b.run = e.run and b.created_at <= e.at group by model) m) s
on conflict do nothing;
analyze sprout_turn_rows;
