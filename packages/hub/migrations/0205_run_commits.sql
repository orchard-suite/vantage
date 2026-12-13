-- The commits a session says it made (VANW-1426): its hooks read each one
-- git prints for it. A commit that names an item claims for the run that
-- made it, never for another run whose folder only stands on it. A session
-- reports a commit as git printed it, short, so a lookup matches the full
-- one by its first seven characters, then by the whole of what was said.
create table run_commits (
  org_id text not null references orgs(id),
  run_id text not null,
  sha text not null check (sha ~ '^[0-9a-f]{7,40}$'),
  at timestamptz not null default now(),
  primary key (org_id, sha, run_id)
);
create index run_commits_short on run_commits (org_id, left(sha, 7));
