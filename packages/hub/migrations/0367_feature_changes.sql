-- Changes tied to the features they changed (VAN-3201): each commit on a
-- default branch keeps its first line, the items it names, and the features
-- it says it changed, by their whole keys, or 'none' when no feature fits.
-- A past commit is tied by a write to `features`, which stands over what a
-- later read of the commit says. A session's own report keeps the same,
-- with its repository and space, and when its stop asked about it once.
-- locks: repository_commits, run_commits
alter table repository_commits
  add column title text,
  add column work text[] not null default '{}',
  add column features text[] not null default '{}';
create index repository_commits_features on repository_commits using gin (features);
alter table run_commits
  add column title text,
  add column features text[] not null default '{}',
  add column repository text,
  add column space text,
  add column asked_at timestamptz;
analyze repository_commits;
analyze run_commits;
