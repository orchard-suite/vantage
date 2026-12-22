-- What a record's person said is theirs (VAN-0030): `said` keeps their
-- words as they said them, which only the people who decided the record
-- read. `words` keeps the same lines as the hub's writer reworded them,
-- one for each line of `said`, which everyone who reads the record sees.
-- A line the writer has not reworded yet is an empty string, and the
-- hub's upkeep fills it.
alter table decisions add column words jsonb not null default '[]';

-- The upkeep finds the records whose words fall behind their said.
analyze decisions;
