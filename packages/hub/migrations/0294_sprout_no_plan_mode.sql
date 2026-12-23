-- Sprout dropped plan mode (VAN-5092): a conversation has no mode. The view
-- reads every column of the rows, so it is made again without the one that
-- goes. A conversation's history keeps the event that once turned it on.
drop view sprout_conversations;
alter table sprout_conversation_rows drop column mode;
create view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
