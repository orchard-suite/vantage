-- A Sprout turn outlives its pod (VAN-5033 point 7). The message a turn took
-- stays `taken` while the turn runs and is `done` when it ends. So a turn
-- whose engine copy stopped or died is found: its message is taken and names
-- its turn, and no copy runs its conversation. Every turn before this one
-- ended long ago.
alter table sprout_queue drop constraint sprout_queue_state_check;
update sprout_queue set state = 'done' where state = 'taken';
alter table sprout_queue add constraint sprout_queue_state_check check (state in ('queued', 'taken', 'done', 'dropped'));

-- The turn that took the message. How many times the turn moved to another
-- copy. Whether the copy that had it handed it over, its transcript kept.
-- What the turn had spent of its limits when it was last heard from.
alter table sprout_queue add column turn text;
alter table sprout_queue add column moves integer not null default 0;
alter table sprout_queue add column handed boolean not null default false;
alter table sprout_queue add column spent jsonb;
create index sprout_queue_running on sprout_queue (conversation_id) where state = 'taken';

analyze sprout_queue;
