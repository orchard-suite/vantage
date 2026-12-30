-- Filing an item, or closing it the day it was filed, is a trail and no
-- friction (VAN-3196), so the score holds neither to a start. A point an
-- agent counted from one of them reads the same number from its measure.
delete from friction_points where builtin and slug in ('filed', 'same-day-share');
update friction_points set counted = '{"from": "score", "measure": "filed"}' where counted ->> 'metric' = 'filed';
update friction_points set counted = '{"from": "score", "measure": "same-day", "of": "filed"}' where counted ->> 'metric' = 'sameDayShare';
