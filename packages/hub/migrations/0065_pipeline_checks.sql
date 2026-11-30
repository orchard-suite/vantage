-- A commit named as a pipeline (VAN-3070) is checked like a named commit,
-- and its connector also reads whether the commit's pipeline passed
-- release-damnit verify. The row stays while that pipeline runs.
alter table commit_checks add column pipeline boolean not null default false;
