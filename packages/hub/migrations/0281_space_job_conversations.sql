-- A space job's conversation belongs to its space (ORC-0077 point 1): its
-- space's owners read it, and its installer reads it only as one of them.
-- A new column goes on the rows, and the view is made again with it.
alter table sprout_conversation_rows add column space_id text references workspaces(id) on delete cascade;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
update sprout_conversation_rows c set space_id = i.workspace_id
  from job_fires f join job_installs i on i.id = f.install_id
 where c.job_run = f.run and i.mode = 'workspace';
analyze sprout_conversation_rows;
