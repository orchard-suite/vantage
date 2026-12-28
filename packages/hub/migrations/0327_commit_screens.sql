-- What a session's commit says and draws (VAN-3135): the items its message
-- names, those it says are done, and the files it changed that draw a
-- screen. The end of the session's turn reads them by run, to ask for the
-- picture an item is still owed. Empty for a commit reported by its sha alone.
alter table run_commits
  add column work text[] not null default '{}',
  add column closes text[] not null default '{}',
  add column screens text[] not null default '{}';
create index run_commits_run on run_commits (org_id, run_id);
analyze run_commits;
