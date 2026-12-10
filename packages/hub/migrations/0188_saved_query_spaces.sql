-- A saved query is a person's own view, or shared in a space (VAN-5044):
-- the space's Work tab lists it for everyone who opens the space. A space
-- that goes away leaves the view its owner's own again.
alter table saved_queries add column workspace_id text references workspaces(id) on delete set null;
create index saved_queries_space on saved_queries (workspace_id) where workspace_id is not null;
analyze saved_queries;
