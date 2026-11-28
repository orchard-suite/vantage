-- The program read (VAN-0003) keeps a bookmark per person, agent, and
-- scope: the feed position the caller last read the change to.
create table program_bookmarks (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  -- The agent that read for the person; '' for the person's own read.
  agent_id text not null default '',
  scope text not null,
  position bigint not null,
  read_at timestamptz not null default now(),
  primary key (org_id, user_id, agent_id, scope)
);
