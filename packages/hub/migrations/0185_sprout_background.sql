-- A message the person sent to the background carries the budget its card set (ORC-0071 point 6); the seat its turn opens holds the steps, which Graft reads back and enforces.
alter table sprout_queue add column background jsonb;
alter table sprout_seats add column steps integer;
