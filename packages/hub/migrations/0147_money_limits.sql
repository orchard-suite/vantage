-- Limits are counted in money (VAN-5033). Every use of the model keeps what
-- it cost in US dollars, and the limits an admin sets are dollars too.

-- A revision keeps its cost beside its tokens, priced as each call ends.
alter table revisions add column cost_usd numeric(12, 6) not null default 0;

-- What revisions spent before this is priced once, here, at the list price
-- of each model on the day this was written (dollars for a million tokens).
-- A model the list does not name is counted at the dearest rates in it.
with list (start, input, output, cache_read, cache_write) as (
  values
    ('claude-fable-5-2', 8, 40, 0.2, 10),
    ('claude-mythos-5-2', 8, 40, 0.2, 10),
    ('claude-fable-5-1', 10, 50, 0.25, 12.5),
    ('claude-mythos-5-1', 10, 50, 0.25, 12.5),
    ('claude-fable-5', 10, 50, 1, 12.5),
    ('claude-mythos-5', 10, 50, 1, 12.5),
    ('claude-opus-5-5', 4, 20, 0.2, 5),
    ('claude-opus-5', 5, 25, 0.5, 6.25),
    ('claude-opus-4-8', 5, 25, 0.5, 6.25),
    ('claude-sonnet-5-5', 2, 10, 0.1, 2.5),
    ('claude-sonnet-5', 2, 10, 0.2, 2.5),
    ('claude-haiku-5-5', 0.5, 2.5, 0.05, 0.625)
),
priced as (
  select r.id,
         (r.input_tokens * coalesce(p.input, 10) + r.output_tokens * coalesce(p.output, 50)
          + r.cache_read_tokens * coalesce(p.cache_read, 1) + r.cache_write_tokens * coalesce(p.cache_write, 12.5)) / 1000000.0 as cost
    from revisions r
    left join lateral (
      select l.* from list l where left(r.model, length(l.start)) = l.start order by length(l.start) desc limit 1
    ) p on true
)
update revisions r set cost_usd = round(priced.cost::numeric, 6) from priced where priced.id = r.id and priced.cost > 0;

-- The limits move from tokens to dollars. A limit set in tokens becomes a
-- dollar for each million of them, rounded up to a cent, for its admin to
-- set again in money.
alter table ai_limits add column daily_usd numeric(12, 2) check (daily_usd > 0);
alter table ai_limits add column monthly_usd numeric(12, 2) check (monthly_usd > 0);
alter table ai_limits add column org_monthly_usd numeric(14, 2) check (org_monthly_usd > 0);
update ai_limits set daily_usd = ceil(daily_tokens / 10000.0) / 100, monthly_usd = ceil(monthly_tokens / 10000.0) / 100, org_monthly_usd = ceil(org_monthly_tokens / 10000.0) / 100;
alter table ai_user_limits add column daily_usd numeric(12, 2) check (daily_usd > 0);
alter table ai_user_limits add column monthly_usd numeric(12, 2) check (monthly_usd > 0);
update ai_user_limits set daily_usd = ceil(daily_tokens / 10000.0) / 100, monthly_usd = ceil(monthly_tokens / 10000.0) / 100;

-- A person reaches their own monthly limit before they can use up the
-- organization's: where the organization has one, each person's is set and
-- sits below it. Limits from before this rule that break it are brought
-- down to half the organization's.
update ai_limits set org_monthly_usd = 0.02 where org_monthly_usd < 0.02;
update ai_limits set monthly_usd = greatest(0.01, round(org_monthly_usd / 2, 2)) where org_monthly_usd is not null and (monthly_usd is null or monthly_usd >= org_monthly_usd);
update ai_user_limits u set monthly_usd = greatest(0.01, round(l.org_monthly_usd / 2, 2))
  from ai_limits l where l.org_id = u.org_id and l.org_monthly_usd is not null and u.monthly_usd >= l.org_monthly_usd;
alter table ai_limits add constraint ai_limits_person_below_org check (org_monthly_usd is null or (monthly_usd is not null and monthly_usd < org_monthly_usd));

alter table ai_limits drop column daily_tokens, drop column monthly_tokens, drop column org_monthly_tokens;
alter table ai_user_limits drop column daily_tokens, drop column monthly_tokens;

-- A Sprout turn that ended at a limit says which: its steps, its own cost,
-- or what its person or the organization had left to spend.
alter table sprout_turns add column limit_hit text check (limit_hit in ('steps', 'cost', 'allowance'));

-- The view of every use carries its cost, which the limits add up.
create or replace view ai_use as
  select org_id, requested_by as user_id, model, kind, state = 'accepted' as accepted,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from revisions
  union all
  select org_id, user_id, model, 'sprout', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from sprout_turns;
