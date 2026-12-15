-- A job the hub fires runs as a conversation on the shared host (ORC-0077
-- point 1). job_run is the fire's run it is: its turns spend its install's
-- budget, not its person's allowance, and it stays out of its person's
-- list of conversations. A new column goes on the rows, and the view is
-- made again with it.
alter table sprout_conversation_rows add column job_run text;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
create unique index sprout_conversation_rows_job_run on sprout_conversation_rows (job_run) where job_run is not null;
analyze sprout_conversation_rows;
