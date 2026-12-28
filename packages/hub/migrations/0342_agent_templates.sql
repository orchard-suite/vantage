-- Which agent templates the runtime runs, which version of each an admin
-- approved, and who may use each (ORC-2008). The runtime tells the hub the
-- whole list; the hub alone says who may use one and which copy runs.
-- locks: orgs, users
create table agent_templates (
  org_id text not null references orgs(id),
  name text not null,
  -- The copy the runtime runs now: its version, the mark it is kept by,
  -- what its runs can touch as one hash, and what the runtime says of it.
  version integer,
  mark text,
  reaches text,
  facts jsonb not null default '{}',
  told_at timestamptz not null default now(),
  -- The runtime still runs it; one it set aside says why.
  offered boolean not null,
  problem text,
  -- The copy that serves people, and who approved it; null when the hub
  -- took it by itself, because it reaches no more than the one before.
  approved_version integer,
  approved_mark text,
  approved_reaches text,
  approved_facts jsonb,
  approved_by text references users(id),
  approved_at timestamptz,
  primary key (org_id, name)
);

-- Who may start a conversation on a template: everyone, a team, or a
-- person. With no row, only an admin may.
create table agent_template_access (
  org_id text not null references orgs(id),
  template text not null,
  subject_kind text not null check (subject_kind in ('org', 'team', 'user')),
  subject_id text not null,
  given_by text references users(id),
  given_at timestamptz not null default now(),
  primary key (org_id, template, subject_kind, subject_id)
);
