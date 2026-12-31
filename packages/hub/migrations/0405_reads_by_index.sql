-- Reads the hub repeats all day find their few rows by an index, never by
-- walking a table that only grows, so its load on a database it shares
-- stays with the work done and not with the history kept.
-- locks: item_rows, decisions, sprout_queue, job_history

-- An item by the name its tracker gave it, in whichever space holds it.
create index item_rows_ref on item_rows (ref) where ref is not null and discarded is null;
-- The records whose ruling a person owes.
create index decisions_waiting on decisions (id) where status = 'proposed' and supersedes_id is not null;
create index decisions_revising on decisions (id) where status = 'accepted' and revision is not null;
-- The messages a conversation still has to take or finish.
create index sprout_queue_open on sprout_queue (conversation_id) where state in ('queued', 'taken');
-- The jobs that failed, or lost their worker on the way.
create index job_history_trouble on job_history (org_id, updated_at) where state = 'failed' or last_error is not null;
-- One release's redraws, by how each ended.
create index job_history_redraws on job_history (org_id, (payload ->> 'release'), state) where kind = 'redraw';
analyze job_history;

-- The one process that reads the whole hub's gauges, until when. It says so
-- again at each export, and another takes over once it stopped.
create table gauge_reader (
  one boolean primary key default true check (one),
  holder text,
  until timestamptz not null default now()
);
insert into gauge_reader default values;
