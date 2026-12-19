-- The hub asks again about a commit an item holds as proof with no release
-- once it leaves its connector's window of history (VAN-3057). Such a row
-- has no person who asked (asked_by is null). When the forge no longer
-- holds the commit on the branch, the row stays, marked here, so the item
-- is told once and the commit is never asked about again.
alter table commit_checks add column refused_at timestamptz;
analyze commit_checks;
