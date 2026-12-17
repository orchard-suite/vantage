-- A turn carries the mark of the run that sent it (VAN-2025): the areas
-- that run read or wrote. The open read of waiting turns leaves such a turn
-- out; it is read only by naming its area, which marks the reader's run.
alter table journal_turns add column areas text[] not null default '{}';
analyze journal_turns;
