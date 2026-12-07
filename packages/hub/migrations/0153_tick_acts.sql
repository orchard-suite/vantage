-- A job's run that ticks lines of an item's Done when leaves an act on its
-- owner's Desk (VAN-3129), one per item per run, and Undo takes the run's
-- ticks there back in one act.
alter table job_acts drop constraint job_acts_kind_check;
alter table job_acts add constraint job_acts_kind_check check (kind in ('made', 'moved', 'ticked'));
