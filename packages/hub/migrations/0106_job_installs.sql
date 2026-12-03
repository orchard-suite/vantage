-- Jobs (VAN-3106, ORC-0062): an admin installs a job template, which the
-- estate's agent runtime runs, into one workspace. The hub holds the
-- install, its switches and settings, and posts each run to the runtime;
-- the runtime runs it. Like a routine, an install is its events: the row is
-- what they fold to, written in the same transaction.
create table job_installs (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id),
  -- The template, by its name in the catalog's agent_template.
  template text not null,
  -- workspace: works on the workspace for no one person; personal: works for each person it names.
  mode text not null check (mode in ('workspace', 'personal')),
  -- suggest: proposes changes a person accepts; do: makes them where the policy allows.
  acts text not null default 'suggest' check (acts in ('suggest', 'do')),
  -- The install's model; null runs the template's.
  model text,
  -- What it may spend in the estate's month, in US dollars; null is no limit of its own.
  budget numeric check (budget is null or budget >= 0),
  guidance text not null default '',
  -- What fires it: a journal day saved, item events, or a schedule.
  trigger jsonb not null,
  -- A workspace job: who turned it on, and when; null while it is off.
  on_by text,
  on_at timestamptz,
  -- A personal job: each person it names, by user id, and whether it is on for them.
  people jsonb not null default '[]'::jsonb,
  -- The request item it was installed from, by key.
  request text,
  installed_by text not null,
  installed_at timestamptz not null,
  removed_at timestamptz,
  removed_by text,
  position bigint not null
);
create unique index job_installs_one on job_installs (workspace_id, template) where removed_at is null;
create index job_installs_live on job_installs (org_id) where removed_at is null;

create table job_install_events (
  position bigserial primary key,
  id text not null unique,
  org_id text not null references orgs(id),
  install_id text not null references job_installs(id) deferrable initially deferred,
  type text not null,
  actor_id text,
  data jsonb not null,
  at timestamptz not null default now()
);
create index job_install_events_of on job_install_events (install_id, position);

-- Each time an install fired, for whom, and why; or why it held back.
-- A key makes a fire that must happen once (a journal day's) happen once.
-- A fire is also its own outbox: the hub posts its event straight to the
-- runtime's events address, tries again with a longer wait each time it
-- could not, and stops for good on a refusal, which it keeps.
create table job_fires (
  id text primary key,
  org_id text not null references orgs(id),
  install_id text not null references job_installs(id),
  person text,
  run text not null unique,
  key text unique,
  at timestamptz not null default now(),
  cause jsonb not null,
  held text,
  event jsonb,
  sent_at timestamptz,
  refused text,
  attempts int not null default 0,
  next_at timestamptz,
  last_error text
);
create index job_fires_of on job_fires (install_id, person, at desc);
create index job_fires_due on job_fires (org_id, next_at) where sent_at is null and refused is null and held is null;

-- How far each organization's installs have read the item events.
create table job_cursors (
  org_id text primary key references orgs(id),
  position bigint not null
);

-- A workspace whose owner stopped every job at once.
create table job_holds (
  workspace_id text primary key references workspaces(id) on delete cascade,
  org_id text not null references orgs(id),
  held_by text not null,
  held_at timestamptz not null default now()
);

-- What an admin sets for every job in the organization: the models an
-- install may pick, and a cap on what all of them spend in a month.
create table job_settings (
  org_id text primary key references orgs(id),
  models text[] not null default '{}',
  cap numeric check (cap is null or cap >= 0),
  set_by text not null,
  set_at timestamptz not null default now()
);
