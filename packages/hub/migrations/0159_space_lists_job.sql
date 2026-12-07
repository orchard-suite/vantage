-- The job that writes a space's lists is space-lists now: it writes the
-- Tasks list and the Work list (VAN-3135). A job the release before queued
-- under its old name runs under the new one, or no worker would take it.
update jobs
   set kind = 'space-lists',
       dedupe_key = 'space-lists:' || (payload ->> 'workspace')
 where kind = 'task-list'
   and state = 'queued'
   and not exists (select 1 from jobs j where j.dedupe_key = 'space-lists:' || (jobs.payload ->> 'workspace'));
delete from jobs where kind = 'task-list' and state = 'queued';
