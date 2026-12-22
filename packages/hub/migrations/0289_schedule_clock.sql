-- The last minute any worker scheduled, so a worker that starts after every
-- worker was down (a release that replaced them all) schedules the minutes
-- nobody did, such as a briefing's time, instead of skipping them.
create table schedule_clock (
  id integer primary key check (id = 1),
  minute text not null
);
