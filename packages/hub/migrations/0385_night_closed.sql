-- A nightly run closes its person's day by saving it, not by ending: a run
-- can end well having said it could not do its work. closed_at is when a
-- fire's run saved the day its night was for, or found it needed no change.
-- Runs before this closed the days they left an act on.
alter table job_fires add column closed_at timestamptz;
update job_fires f set closed_at = a.at
  from job_acts a
 where a.run = f.run and a.kind = 'made' and a.thing like 'journal:%/' || (f.cause ->> 'night');
