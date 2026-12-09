-- The call that set a run's mark on an area, so the refusal of a later write can name it (VANW-914).
alter table run_marks add column read text;
