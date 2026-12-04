-- What a job did for a person (VAN-5022). Each thing a job's run made or
-- moved on a person's behalf is one act, on that person's Desk: a thing it
-- made opens, and a thing it moved carries Undo and Dismiss. An act left
-- alone stays, and counts as accepted. The Desk lists a person's runs since
-- they last looked, so a look is kept per person.
create table job_acts (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  run text not null,
  install_id text not null references job_installs(id),
  template text not null,
  person text not null references users(id) on delete cascade,
  kind text not null check (kind in ('made', 'moved')),
  title text not null,
  -- The thing, as kind:id (document:<id>, journal:<workspace>/<day>), and where it sits now.
  thing text not null,
  workspace_id text not null references workspaces(id) on delete cascade,
  -- What reverses it; null for a thing it made.
  undo jsonb,
  at timestamptz not null default now(),
  undone_at timestamptz,
  dismissed_at timestamptz,
  unique (run, kind, thing)
);
create index job_acts_open on job_acts (person, at desc) where undone_at is null and dismissed_at is null;
create index job_acts_template on job_acts (org_id, template);

create table desk_looks (
  user_id text primary key references users(id) on delete cascade,
  at timestamptz not null
);

-- Where a job's runs may write (VAN-2024): `own` keeps them to their
-- person's own space and area. The install keeps what its template said.
alter table job_installs add column fence text check (fence in ('own'));
