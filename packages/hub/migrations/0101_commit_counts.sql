-- Commits counted by person and day (VAN-3098). The git connector reports
-- every commit on a repository's default branch with its author, whether
-- or not it names an item; the hub keeps each once, with the workspace of
-- the connector that read it, so a commit that falls out of the history
-- the connector reads stays counted. The recount turns these rows into
-- `commit` facts, matching each author to a person by an address they
-- are known by, so a person learned later counts their earlier commits.
-- No number of lines changed is kept.
create table repository_commits (
  org_id text not null references orgs(id),
  repository text not null,
  sha text not null,
  at timestamptz not null,
  author_email text check (author_email = lower(author_email)),
  author_name text,
  workspace_id text not null,
  source_id text not null,
  primary key (org_id, repository, sha)
);
create index repository_commits_at on repository_commits (org_id, at);

alter table work_facts drop constraint work_facts_fact_check;
alter table work_facts add constraint work_facts_fact_check check (fact in ('run', 'worked', 'shipped', 'release', 'came-back', 'ask', 'approval', 'spend', 'time', 'commit'));

-- A git identity a person's catalog entry lists is an address they are
-- known by, so a commit by it counts for them.
alter table person_addresses drop constraint person_addresses_source_check;
alter table person_addresses add constraint person_addresses_source_check check (source in ('sign-in', 'scope-tree', 'admin', 'tracker', 'catalog'));
