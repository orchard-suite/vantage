-- What leaves the hub with a key, or runs from inside its network, waits for
-- an admin whatever the hub's settings say. `held` says which: a publication
-- to anything but a plain web address, or one that names a stored secret; a
-- connector the shared pool runs. `cleared_mark` is where a publication sent
-- when an admin last approved it, so taking a site down never sends a key to
-- a place no admin read.
-- locks: publications, sources
alter table publications add column held boolean not null generated always as (target <> 'webhook' or config ? 'secret') stored;
alter table publications add column cleared_mark text;
update publications p set cleared_mark = md5(p.target || ' ' || p.config::text) where p.approval in ('approved', 'stopped');
alter table sources add column held boolean not null generated always as (every_minutes is not null) stored;
analyze publications;
analyze sources;
