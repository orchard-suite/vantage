-- The live sources of a person's day that reached their tools at its last
-- whole read (VAN-5052). Today's first read asks no live source, so it
-- draws a lane only for a source named here, and never shows one it then
-- takes away.
alter table users add column day_reached text[] not null default '{}';
