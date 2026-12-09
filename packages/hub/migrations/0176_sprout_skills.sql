-- Sprout's skills (VAN-5042 points 16 and 17).
--
-- sprout_skills: every version of every skill and command Sprout may load.
-- `namespace` is the plugin name Sprout sees it under: a marketplace
-- plugin's name, `estate` for the estate's own, or a workspace's slug.
-- A version is kept while a conversation that began with it may resume,
-- so a conversation keeps the versions it started with until it ends.
create table sprout_skills (
  id text primary key,
  org_id text not null references orgs(id),
  origin text not null check (origin in ('marketplace', 'estate', 'workspace')),
  namespace text not null,
  workspace_id text references workspaces(id) on delete cascade,
  kind text not null check (kind in ('skill', 'command')),
  name text not null,
  version integer not null,
  -- The hash of its files, so a sync that finds nothing new writes nothing.
  digest text not null,
  description text not null default '',
  -- Path to text: SKILL.md, or the command's file, and what sits beside it.
  files jsonb not null,
  -- Files that would run as programs: kept out, and named to Sprout as scripts it cannot run.
  scripts text[] not null default '{}',
  -- Why it is not loaded, when it asks for a tool or a power.
  refused text,
  state text not null check (state in ('live', 'past')),
  author_id text references users(id),
  created_at timestamptz not null default now(),
  unique (org_id, namespace, kind, name, version)
);
create unique index sprout_skills_live on sprout_skills (org_id, namespace, kind, name) where state = 'live';

-- The versions a conversation began with: it loads these at every open until it ends.
alter table sprout_conversations add column skills text[];

-- Each time a turn used a skill, for the catalog's counts and the work log.
create table sprout_skill_uses (
  id text primary key,
  org_id text not null references orgs(id),
  skill_id text references sprout_skills(id) on delete set null,
  namespace text not null,
  name text not null,
  conversation_id text not null,
  user_id text not null references users(id),
  created_at timestamptz not null default now()
);
create index sprout_skill_uses_by_skill on sprout_skill_uses (org_id, namespace, name, created_at);
