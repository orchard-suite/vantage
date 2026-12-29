-- The space a person keeps a conversation of theirs in (VAN-5087): the one
-- they started it in or moved it to. Never `space_id`, which makes a job's
-- conversation its space's to read; this one stays its person's alone. The
-- view reads every column of the rows, so it is made again.
-- locks: workspaces, sprout_conversation_rows, sprout_conversations
alter table sprout_conversation_rows add column in_space text references workspaces(id) on delete set null;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
create index sprout_conversation_rows_in_space on sprout_conversation_rows (in_space) where in_space is not null;
analyze sprout_conversation_rows;
