-- The hub counts each job run from its own turns (ORC-0062 point 9): a
-- turn names the run its conversation is, and it outlives that
-- conversation, so a run stays counted after its conversation goes. A
-- sent fire keeps the template version the runtime offered when it went,
-- so a job's measures split by version.
alter table sprout_turns add column run text;
update sprout_turns t set run = c.job_run from sprout_conversation_rows c where c.id = t.conversation_id and c.job_run is not null;
create index sprout_turns_run on sprout_turns (org_id, run) where run is not null;
alter table job_fires add column version int;
analyze sprout_turns;
