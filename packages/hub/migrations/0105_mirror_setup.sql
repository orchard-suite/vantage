-- What a mirror kept of its tracker's setup (VAN-3052): when it last read
-- the project's statuses and boards, and each thing that did not come
-- across, for its Settings and its answer.
alter table workspace_mirrors add column setup jsonb not null default '{}'::jsonb;
