-- A rule may turn on each install it makes, as its maker (VANW-6777): a
-- job every program needs, such as the program job, then runs in a space
-- from the day the space is made, with nobody installing or switching it
-- later. A rule made before this leaves its installs off, as it always did.
alter table job_rules add column turns_on boolean not null default false;
