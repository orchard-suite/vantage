-- The tracker's own fields a mirror's mapping was written knowing the hub
-- carries as standard labels. A mapping that leaves one out with ~ before
-- the hub carried it said nothing against it, so the hub reads that ~ as
-- nothing, takes it out of the mapping on the mirror's next run, and adds
-- the field here. Every mirror made before this column holds none.
alter table workspace_mirrors add column standard text[] not null default '{}';
