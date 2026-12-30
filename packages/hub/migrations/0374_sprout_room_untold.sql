-- A shared host that may not read its nodes told of none, and the day kept
-- that as no nodes and as people who waited for one (VANW-7614). Those
-- stretches say nothing true of the day.
delete from sprout_room_slots where nodes = 0;
