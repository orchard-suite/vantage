-- locks: workspaces, budgets, run_spend
-- What agents may spend building in a workspace, a day and a month, apart
-- from what a person may spend in chats. A workspace holds a limit of each
-- span, so a budget is one a span; every other subject keeps one a measure.
alter table budgets drop constraint budgets_pkey;
alter table budgets add primary key (org_id, subject, measure, span);

-- What each report says its run spent since the one before (spent), and
-- what that was: building, on the workspace that pays for it, or talking.
-- A report with no kind yet was not placed and reads as talking; the net
-- places it (tracking/spend-place.ts). chat is a Sprout chat on a person's
-- own computer, whose turns are kept with its person's: it counts there
-- and nowhere else.
-- changed is what the run's runtime said it changed by then: each
-- repository, the workspace it is in, and how many times.
alter table run_spend
  add column spent numeric(14, 6) not null default 0,
  add column kind text check (kind in ('building', 'talking', 'chat')),
  add column workspace_id text references workspaces(id) on delete set null,
  add column changed jsonb;
update run_spend s set spent = d.spent
  from (select org_id, run, at, greatest(0, usd - coalesce(max(usd) over (partition by org_id, run order by at rows between unbounded preceding and 1 preceding), 0)) as spent from run_spend) d
 where d.org_id = s.org_id and d.run = s.run and d.at = s.at;
create index run_spend_unplaced on run_spend (org_id, run) where kind is null;
create index run_spend_workspace on run_spend (workspace_id) where workspace_id is not null;

analyze run_spend;
