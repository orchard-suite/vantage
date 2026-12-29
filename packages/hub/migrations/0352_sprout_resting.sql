-- One more reason the hub settles a conversation by itself (VAN-5087): it
-- builds an item that cannot go on now, since it waits or asks its person.
alter table sprout_conversation_rows
  drop constraint sprout_conversation_rows_settled_why_check,
  add constraint sprout_conversation_rows_settled_why_check check (settled_why in ('quiet', 'finished', 'day', 'resting'));
