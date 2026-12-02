-- A person's time (VAN-3095). Time on an item is an item event (timed),
-- so its log stays the item's truth; this index finds a person's entries
-- by the day they name, which is not the day they were written.
create index item_events_timed on item_events ((data ->> 'userId'), (data ->> 'day')) where type = 'timed';

-- Time off an item: meetings, administration, leave, in the categories
-- the organization defines, against a program or none. Appended, never
-- edited: the newest entry for a person, day, category, and program is
-- the one that counts, and hours 0 takes it back.
create table time_log (
  position bigserial primary key,
  id text not null unique,
  org_id text not null references orgs(id),
  user_id text not null,
  day date not null,
  category text not null,
  scope text,
  hours double precision not null check (hours >= 0 and hours <= 24),
  note text,
  line text,
  actor_id text,
  agent_id text,
  at timestamptz not null default now()
);
create index time_log_person on time_log (org_id, user_id, day);

-- Planned time read from the organization's time system, by person, day,
-- and the charge line's project and task as the time system names them.
-- A reader replaces whole periods; nothing else writes it.
create table time_planned (
  org_id text not null references orgs(id),
  user_id text not null,
  day date not null,
  project text not null,
  task text not null default '',
  hours double precision not null,
  primary key (org_id, user_id, day, project, task)
);

-- Time joins the daily counts: hours by person, item or category, and
-- program on the day they name. Time off an item has no workspace.
alter table work_facts alter column workspace_id drop not null;
alter table work_facts drop constraint work_facts_fact_check;
alter table work_facts add constraint work_facts_fact_check check (fact in ('run', 'worked', 'shipped', 'release', 'came-back', 'ask', 'approval', 'spend', 'time'));
