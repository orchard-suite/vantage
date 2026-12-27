-- A conversation that reads a plan again keeps the plan as its item, as
-- `refresh` (VAN-3211), beside `step` and `start`.
alter table sprout_conversation_rows drop constraint sprout_conversation_rows_works_check;
alter table sprout_conversation_rows add constraint sprout_conversation_rows_works_check check (works in ('step', 'start', 'refresh'));
