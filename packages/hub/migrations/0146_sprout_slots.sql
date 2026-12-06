-- Sprout's engine runs in pods of its own, each with a fixed number of
-- slots (VAN-5033). A turn is admitted before it starts: the conversation
-- names when its turn was let in, and no other turn of it starts until that
-- is cleared or its runner's lease runs out.
alter table sprout_conversations add column turn_at timestamptz;
-- The turns a person runs now are counted on every admission.
create index sprout_conversations_turns on sprout_conversations (user_id) where turn_at is not null;

-- A message a schedule sent, not a person at the keyboard: it is let in
-- after every person's own. `told_at` is when its conversation was told the
-- message waits for a slot, so it is told once.
alter table sprout_queue add column scheduled boolean not null default false;
alter table sprout_queue add column told_at timestamptz;
create index sprout_queue_line on sprout_queue (created_at) where state = 'queued';

analyze sprout_conversations;
analyze sprout_queue;
