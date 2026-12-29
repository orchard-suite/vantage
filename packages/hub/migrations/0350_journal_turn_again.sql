-- A turn sent again on purpose (JNL-5005) waits for the run by hand that names its
-- day, so days written again never hold up the turns of the day at hand.
-- locks: journal_turns
alter table journal_turns add column again boolean not null default false;
analyze journal_turns;
