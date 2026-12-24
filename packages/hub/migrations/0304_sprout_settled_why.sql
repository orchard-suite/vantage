-- Why the hub settled a conversation by itself (VAN-5087): it sat quiet,
-- or its item's work finished. A person's own settle leaves it empty, so
-- their list can say which conversations the hub put away. The view reads
-- every column of the rows, so it is made again.
-- locks: sprout_conversation_rows, sprout_conversations
drop view sprout_conversations;
alter table sprout_conversation_rows add column settled_why text check (settled_why in ('quiet', 'finished'));
create view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
