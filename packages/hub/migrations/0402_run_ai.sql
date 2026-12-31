-- A run keeps which AI it is (VAN-5010): claude, openai, and so on, as its
-- session says when it starts, else as the first model it reports says. A
-- run from before takes it from the models it reported, and a Sprout
-- conversation's from the model it ran on.
alter table runs add column ai text;

create function pg_temp.ai_named(said text) returns text language sql immutable as $$
  select case
    when said ~* 'claude|anthropic' then 'claude'
    when said ~* 'codex|chatgpt|openai|^gpt-|^o[0-9]' then 'openai'
    when said ~* 'gemini' then 'gemini'
    when said ~* 'grok' then 'grok'
    when said ~* 'cursor' then 'cursor'
    when said ~* 'copilot' then 'copilot'
  end
$$;

update runs r set ai = s.ai
  from (select distinct on (org_id, run) org_id, run, pg_temp.ai_named(usage -> 0 ->> 'model') as ai from run_spend order by org_id, run, at) s
 where r.org_id = s.org_id and r.id = s.run and s.ai is not null;

update runs r set ai = pg_temp.ai_named(coalesce(c.ran, c.model))
  from sprout_conversation_rows c
 where r.ai is null and r.org_id = c.org_id and r.id = 'conversation:' || c.id and pg_temp.ai_named(coalesce(c.ran, c.model)) is not null;

analyze runs;
