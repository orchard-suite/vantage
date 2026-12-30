-- The room is told every ten seconds while someone looks at it and once a
-- minute while nobody does (VAN-5104), so a look now counts for the time it
-- stands for: a part of a half minute, or several.
alter table sprout_room_slots alter column looks type double precision;
