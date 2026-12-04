-- An install's budget is an amount over a rolling window (VAN-3119):
-- {"amount": <US dollars>, "per": "<n>d" | "<n>h"}. Each budget of n
-- dollars a month becomes n per 30 days, on the rows, the events they
-- fold from, and the settings each rule gives the installs it makes.
alter table job_installs drop constraint if exists job_installs_budget_check;
alter table job_installs alter column budget type jsonb using
  case when budget is null then null else jsonb_build_object('amount', budget, 'per', '30d') end;

update job_install_events
   set data = jsonb_set(data, '{budget}', jsonb_build_object('amount', data -> 'budget', 'per', '30d'))
 where jsonb_typeof(data -> 'budget') = 'number';

update job_rules
   set settings = jsonb_set(settings, '{budget}', jsonb_build_object('amount', settings -> 'budget', 'per', '30d'))
 where jsonb_typeof(settings -> 'budget') = 'number';
