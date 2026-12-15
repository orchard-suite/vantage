-- The shared host (ORC-0077): Graft, which runs every person's conversation
-- in a sandbox of its own. One line for the whole organization, held by the
-- hub's own runtime; a conversation on it names the host `sandbox`.

-- What the shared host's last hello said, and when its line last carried anything.
create table sprout_shared_hosts (
  org_id text primary key references orgs(id),
  agent text,
  cannot text[] not null default '{}',
  seen_at timestamptz
);

-- The shared host's line reads every person's commands at once.
create index sprout_host_commands_shared on sprout_host_commands (org_id, machine, id);
