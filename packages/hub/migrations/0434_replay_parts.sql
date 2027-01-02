-- locks: forecast_replays
-- Whether the work had open parts when its forecast was made. A forecast of
-- a single piece rests on other ground than one of work with parts, and work
-- may gain its first part later, so how often each holds is counted by what
-- was forecast. Every row is played again from the events.
delete from forecast_replays;
alter table forecast_replays add column parts boolean not null default false;
