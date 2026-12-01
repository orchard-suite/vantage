-- A run is live while its bridge beats (VAN-3080). A beat keeps the run's
-- seen time and says it beats; a beating run unheard for long enough is
-- lost, and a hub pass ends its claims. A run that ends says how and when,
-- and the bridge's git facts say where it stood.
alter table runs add column seen_at timestamptz;
alter table runs add column beats boolean not null default false;
alter table runs add column ended text;
alter table runs add column ended_at timestamptz;
alter table runs add column facts jsonb;
create index runs_beating on runs (seen_at) where beats and ended is null;

-- After a run ends unfinished, its item is held for the same agent to
-- resume for a short time: the agent, the run that ended, and until when.
alter table items add column resume_agent text;
alter table items add column resume_run text;
alter table items add column resume_until timestamptz;

-- The pass that ends lost and lapsed claims sends their notices; the
-- sweep that did it alone is gone.
delete from jobs where kind = 'lapse-notices';
