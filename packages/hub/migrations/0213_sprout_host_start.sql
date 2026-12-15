-- When the ask that opens a hosted conversation on its host was made: the
-- hub times a ready host and the agent's first word from it, then clears it.
alter table sprout_hosted add column asked_at timestamptz;
