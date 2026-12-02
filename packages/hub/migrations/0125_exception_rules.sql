-- The rules an exception bends (VAN-3020): entries of its line's
-- checked_by, by id. Empty bends every rule that checks the line.
alter table standard_exceptions add column rules jsonb not null default '[]'::jsonb;
