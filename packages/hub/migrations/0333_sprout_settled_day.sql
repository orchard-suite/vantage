-- One more reason the hub settles a conversation by itself (VAN-5087): it
-- was its person's conversation for a day that ended.
alter table sprout_conversation_rows
  drop constraint sprout_conversation_rows_settled_why_check,
  add constraint sprout_conversation_rows_settled_why_check check (settled_why in ('quiet', 'finished', 'day'));
