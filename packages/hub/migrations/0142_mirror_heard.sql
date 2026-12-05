-- The tickets a tracker's change events named for a mirror (VAN-3076),
-- each until a run of the mirror's connector reads it again. The event's
-- text is never kept: only which ticket changed, and when the hub heard.
-- A mirror that hears events reads on them, and its timed read becomes the
-- net, at a longer interval; net_at is when the hub last served it one.

create table mirror_heard (
  workspace_id text not null references workspaces(id) on delete cascade,
  key text not null,
  heard_at timestamptz not null default now(),
  -- When a run that began after the event wrote the ticket; null while it waits.
  read_at timestamptz,
  primary key (workspace_id, key)
);

alter table workspace_mirrors add column net_at timestamptz;

analyze workspace_mirrors;
