-- Job templates by kind of space (VAN-3112). An admin installs a template
-- into every workspace of a kind with a rule: the rule installs it in each
-- such workspace now and in each one made or changed to fit later. An
-- install keeps the rule that made it, the settings its template offers,
-- and the values picked: the workspace's, or each person's on their entry
-- in people.
create table job_rules (
  id text primary key,
  org_id text not null references orgs(id),
  template text not null,
  -- The kind of space: personal, team, program, program:<key>, scope:<key>, or workspace:<slug>.
  fit text not null,
  -- What each install it makes starts with: acts, model, budget, guidance.
  settings jsonb not null default '{}'::jsonb,
  made_by text not null,
  made_at timestamptz not null default now(),
  removed_by text,
  removed_at timestamptz
);
create unique index job_rules_one on job_rules (org_id, template, fit) where removed_at is null;

alter table job_installs add column rule text references job_rules(id);
alter table job_installs add column options jsonb not null default '[]'::jsonb;
alter table job_installs add column "values" jsonb not null default '{}'::jsonb;
