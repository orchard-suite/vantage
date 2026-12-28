-- locks: saved_queries, sprout_conversation_rows
-- A saved view its person shows in Orchestrate's Plans (VAN-3211): the
-- next batch of what it finds, in its order and up to its limit, is
-- planned from there.
alter table saved_queries add column in_plans boolean not null default false;
analyze saved_queries;
-- The hub's own agents at work now, which lock the work they were handed
-- (tracking/lock.ts): read by every write of an item, and nearly always none.
create index sprout_conversations_locking on sprout_conversation_rows (org_id) where state = 'working' and (works = 'refresh' or job_run is not null);
