-- A commit a person names as an item's proof waits here until the git
-- connector that reads its repository checks it on its next run
-- (VAN-3037). The hub holds no forge credential, so the check rides on
-- the connector's own run; the row goes once the run answers it.
create table commit_checks (
  item_id text not null references items(id) on delete cascade,
  org_id text not null references orgs(id),
  source_id text not null references sources(id) on delete cascade,
  -- host/owner/name, as the connector names it.
  repository text not null,
  -- The hash as the person named it.
  sha text not null,
  asked_by text,
  asked_at timestamptz not null default now(),
  primary key (item_id, repository, sha)
);
create index commit_checks_source on commit_checks (source_id);
