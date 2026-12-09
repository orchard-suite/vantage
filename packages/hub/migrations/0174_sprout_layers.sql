-- Sprout's instructions in layers (VAN-5042 points 14 and 15): the kernel in
-- code, then the estate's layer, each workspace's layer, and the person's own
-- preference. Every version of a layer is kept. An estate layer goes live only
-- after Sprout's evals pass on it; a text that was live before goes live at
-- once, so going back is one act.
create table sprout_layers (
  id text primary key,
  org_id text not null references orgs(id),
  -- null for the estate's layer; a workspace's own otherwise.
  workspace_id text references workspaces(id) on delete cascade,
  version integer not null,
  text text not null,
  author_id text references users(id),
  state text not null check (state in ('checking', 'live', 'failed', 'past')),
  -- What the evals said: each case's score and its failed graders.
  verdict jsonb,
  -- The engine copy checking it now, and until when that holds unless renewed.
  checker text,
  checker_until timestamptz,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create unique index sprout_layers_version on sprout_layers (org_id, coalesce(workspace_id, ''), version);
-- One live version per layer.
create unique index sprout_layers_live on sprout_layers (org_id, coalesce(workspace_id, '')) where state = 'live';
create index sprout_layers_checking on sprout_layers (created_at) where state = 'checking';
