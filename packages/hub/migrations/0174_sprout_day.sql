-- A person's conversation for the day (VAN-5042 point 5): the day it is
-- theirs for, as YYYY-MM-DD in their time zone. One a day for each person;
-- a one-off conversation has none. And when the hub last asked a quiet
-- conversation to compact before its cache ran out (point 8), so two
-- copies of the engine never ask twice.
alter table sprout_conversations
  add column day text,
  add column quiet_at timestamptz;
create unique index sprout_conversations_day on sprout_conversations (org_id, user_id, day) where day is not null;
analyze sprout_conversations;
