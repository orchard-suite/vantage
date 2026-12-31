-- How much of an estate is documented, fresh, and owned (VAN-0004): what
-- each diagram says of its boxes, who commits to each repository, who a
-- person named to answer for a thing, and what that comes to in each space.
--
--   document_things     one row for each document, with what it says of
--                       the estate: its repository, whether it holds a
--                       page, and each box with whether a page names it,
--                       what it is bound to, and the files under it.
--                       `authors` adds up, box by box, who the connectors
--                       saw change those files. A document with no row is
--                       read by the next run of the detectors.
--   repository_authors  who commits to each repository's default branch,
--                       counted as each commit is first kept.
--   thing_owners        who a person named to answer for a repository, or
--                       for a diagram that holds no page (one that does
--                       keeps its owner on page_keep).
--   space_coverage      what a space's page reads: the counts, and in
--                       `missing` the few things that lack the most; and
--                       in `things` each thing with what it lacks. A run
--                       of the detectors writes it.
-- locks: orgs, workspaces, documents, users
create table document_things (
  document_id text primary key references documents(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  repository text,
  paged boolean not null default false,
  boxes jsonb not null default '[]'::jsonb,
  authors jsonb not null default '{}'::jsonb
);
create index document_things_repository on document_things (org_id, repository);

create table repository_authors (
  org_id text not null references orgs(id) on delete cascade,
  repository text not null,
  email text not null check (email = lower(email)),
  name text,
  commits integer not null,
  first_at timestamptz not null,
  last_at timestamptz not null,
  workspace_id text not null,
  primary key (org_id, repository, email)
);

create table thing_owners (
  org_id text not null references orgs(id) on delete cascade,
  kind text not null check (kind in ('diagram', 'repository')),
  key text not null,
  owner_id text not null references users(id) on delete cascade,
  named_by text references users(id) on delete set null,
  named_at timestamptz not null default now(),
  primary key (org_id, kind, key)
);
create index thing_owners_owner on thing_owners (owner_id);

create table space_coverage (
  workspace_id text primary key references workspaces(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  parts integer not null,
  documented integer not null,
  fresh integer not null,
  owned integer not null,
  things jsonb not null,
  missing jsonb not null,
  worked_at timestamptz not null default now()
);
create index space_coverage_org on space_coverage (org_id);

insert into repository_authors (org_id, repository, email, name, commits, first_at, last_at, workspace_id)
  select org_id, repository, author_email, (array_agg(author_name order by at desc) filter (where author_name is not null))[1], count(*), min(at), max(at), (array_agg(workspace_id order by at desc))[1]
    from repository_commits where author_email is not null group by org_id, repository, author_email;

analyze repository_authors;
