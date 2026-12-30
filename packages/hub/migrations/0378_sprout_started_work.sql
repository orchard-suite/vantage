-- A chat's line in its person's list says how the work it started stands
-- (ORC-0069 point 8), so the list reads each chat's started items, and a
-- move of an item finds the chats that started it.
create index sprout_offers_started on sprout_offers (conversation_id) where item_id is not null;
create index sprout_offers_item on sprout_offers (item_id) where item_id is not null;
