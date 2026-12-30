-- A personal job's run that drops a task of its person's leaves an act on
-- their Inbox with the note that says why, one per task per run, and Undo
-- puts the task back where it stood.
alter table job_acts drop constraint job_acts_kind_check;
alter table job_acts add constraint job_acts_kind_check check (kind in ('made', 'moved', 'ticked', 'dropped'));
