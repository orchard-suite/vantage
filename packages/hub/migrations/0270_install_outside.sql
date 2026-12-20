-- How a triage install weighs a request from outside its space's team
-- (VAN-3210): strict, the shipped default, by the hostile reading of
-- guide#alignment; open, by the door's questions alone. Every install
-- holds it; only a triage install reads it. One made before this was
-- strict, as the guide then read.
alter table job_installs add column outside text not null default 'strict' check (outside in ('strict', 'open'));
