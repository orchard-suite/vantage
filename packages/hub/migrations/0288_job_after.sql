-- A job may start after another of its person's jobs picked for the same time (VAN-3217): the
-- template names the job it starts after, and each install keeps what its template says now.
alter table job_installs add column after text;
-- A fire that waits names the fire it starts after, by that fire's key; it is held until that one ends.
alter table job_fires add column waits_on text;
create index job_fires_waiting on job_fires (org_id) where waits_on is not null;
analyze job_installs;
analyze job_fires;
