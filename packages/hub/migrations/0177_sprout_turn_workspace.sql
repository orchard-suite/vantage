-- The workspace a Sprout turn was asked from (VAN-5042 point 19): the one
-- whose page the person was on when they wrote the message the turn
-- answered, so Sprout's spend splits by workspace. None when they wrote
-- from no workspace's page.
alter table sprout_turns add column workspace_id text references workspaces(id) on delete set null;
create index sprout_turns_workspace on sprout_turns (org_id, workspace_id, created_at) where workspace_id is not null;
analyze sprout_turns;
