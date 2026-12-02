-- What a time system connector reads (VAN-3097): each push replaces whole
-- periods of hours, planned hours, and labor cost, and brings the people,
-- charge lines, and working calendars they name. These are the daily
-- counts of time from the time system, one row per person, charge line,
-- and day; time a person logs on an item is a separate source, kept in
-- the item log. People and programs are matched when the rows are read,
-- so a change to a catalog or a program's charge lines needs no reload.
create table time_sources (
  source_id text primary key references sources(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  system text not null,
  -- The organization's expected hours a working day, and its working weekdays (0 Sunday).
  hours_per_day double precision not null,
  workdays integer[] not null,
  read_at timestamptz not null default now()
);

create table time_people (
  source_id text not null references sources(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  id text not null,
  name text not null,
  email text,
  calendar text,
  active boolean not null default true,
  primary key (source_id, id)
);

create table time_lines (
  source_id text not null references sources(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  id text not null,
  project text not null,
  project_id text not null,
  project_name text,
  task text,
  task_name text,
  task_code text,
  service_item text,
  primary key (source_id, id)
);

create table time_calendars (
  source_id text not null references sources(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  id text not null,
  name text,
  hours_per_day double precision not null,
  workdays integer[] not null,
  non_working text[] not null default '{}',
  primary key (source_id, id)
);

create table time_hours (
  source_id text not null references sources(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  -- actual: hours charged; planned: hours planned.
  kind text not null check (kind in ('actual', 'planned')),
  person text not null,
  line text not null,
  day date not null,
  hours double precision not null
);
create index time_hours_day on time_hours (org_id, day);
create index time_hours_source on time_hours (source_id, day);

-- Each project's labor cost a month, as the time system computes it: never a rate or a cost by person.
create table time_labor (
  source_id text not null references sources(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  project text not null,
  month text not null,
  amount double precision not null,
  currency text not null,
  primary key (source_id, project, month)
);

-- Each person's id in the time system, as the catalog carries it.
create table person_time_ids (
  org_id text not null references orgs(id) on delete cascade,
  time_id text not null,
  user_id text not null references users(id) on delete cascade,
  primary key (org_id, time_id)
);

-- Labor cost by program and month leaves for the catalog (ORC-4012): a new
-- month's cost, or a program's charge lines changing, asks for a push.
create trigger catalog_push_time_labor after insert or update or delete on time_labor for each row execute function catalog_push_queue();
create trigger catalog_push_scope_profile after update of profile on scopes for each row execute function catalog_push_queue();
