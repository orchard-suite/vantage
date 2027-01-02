-- Mail from someone outside that waits for the team (VAN-3163 point 2): a
-- person no list of the space knows, or one it could not ask the catalog
-- about. It is the mail as Dispatch handed it over, with its secrets cut
-- out, until it is filed or dropped; then its row is gone.
-- And the lane the catalog last said someone who wrote is in (point 1): one
-- row for a person who wrote, never the list.
-- locks: orgs, workspaces, users
create table held_mails (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  client text not null,
  source text not null,
  event_id text not null,
  sender text not null,
  data jsonb not null,
  cut jsonb not null,
  why text not null check (why in ('unknown', 'unanswered')),
  lane text,
  thing text,
  tied_by text references users(id) on delete set null,
  run text,
  run_link text,
  tries integer not null default 0,
  at timestamptz not null default now(),
  unique (org_id, source, event_id)
);
comment on column held_mails.thing is 'the key of the thing on the lane''s list a team member tied its sender to, while the action that adds the contact runs';
comment on column held_mails.tries is 'how many of those actions ended without adding it, so the next one is a run of its own';
create index held_mails_space on held_mails (workspace_id, at);

create table lane_contacts (
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  lane text not null,
  at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
