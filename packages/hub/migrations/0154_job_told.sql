-- A job's run tells its person when it ends (VAN-6006): when the hub told
-- it, or let it go untold after a day. Runs sent before this are not news,
-- so they count as told.
alter table job_fires add column told_at timestamptz;
update job_fires set told_at = coalesce(sent_at, at);
create index job_fires_open on job_fires (org_id, at) where sent_at is not null and told_at is null;
analyze job_fires;

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof',
  'bundle', 'bundle-ask', 'job'
));
