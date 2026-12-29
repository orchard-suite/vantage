-- The shelf the runtime told the hub of (ORC-1023 point 10): every tool an
-- agent can hold, its product, and its levels in words, as one list. The
-- runtime alone keeps a tool's address, scopes, and credential.
create table agent_shelf (
  org_id text primary key references orgs(id),
  tools jsonb not null,
  told_at timestamptz not null default now()
);
