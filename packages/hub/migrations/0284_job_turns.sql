-- A job's turns on the shared host are kept beside people's, by their run,
-- so the Jobs room meters each run from the hub's own rows (VAN-3216).
-- sprout_turns is people's turns alone: a read of a person's use, their
-- allowance, or Sprout's measures hides a job's turns with no condition of
-- its own, as a job spends its install's budget, never its person's.
-- The Jobs room reads sprout_turn_rows.
alter table sprout_turns rename to sprout_turn_rows;
create view sprout_turns as select * from sprout_turn_rows where run is null;
create or replace view ai_use as
  select org_id, requested_by as user_id, model, kind, state = 'accepted' as accepted,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from revisions
  union all
  select org_id, user_id, model, 'sprout', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from sprout_turns
  union all
  select org_id, user_id, model, 'ask', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from ai_asks;
