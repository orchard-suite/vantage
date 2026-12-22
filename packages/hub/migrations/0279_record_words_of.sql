-- A record's `words` state only what its person decided (VAN-0030): the
-- hub writes them from the whole of `said`, read beside the Decision, and
-- leaves out what decides nothing. `words_of` keeps the `said` they were
-- written from, so the upkeep finds a record whose words fall behind. It
-- starts empty, so every record's words are written again this way.
alter table decisions add column words_of jsonb;

-- The upkeep finds the records whose words fall behind their said.
analyze decisions;
