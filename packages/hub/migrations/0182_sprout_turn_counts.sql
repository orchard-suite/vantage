-- What each Sprout turn did, for the counts the catalog keeps (ORC-0071
-- point 12): its tool calls, the ones that failed, and how long its message
-- waited for it. No count reads a conversation.
alter table sprout_turns add column tools integer not null default 0;
alter table sprout_turns add column tool_errors integer not null default 0;
alter table sprout_turns add column waited_ms integer;
