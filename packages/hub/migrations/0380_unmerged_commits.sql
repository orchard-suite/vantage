-- An item whose lines are all met is not done while a commit a session made
-- for it is not merged (VANW-1456), so finishing one finds the commits that
-- name it.
create index run_commits_work on run_commits using gin (work);
