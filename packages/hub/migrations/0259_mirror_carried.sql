-- The labels a mirror's items are known to carry: each one a run read
-- across every ticket, by a full read or a fill that reached the last
-- ticket. A label a mirror's kinds declare from a tracker field that is not
-- here is owed a fill, however it came onto the kind. A mirror made before
-- this column knows of none, so its next runs fill every such label, field
-- by field. The owed list kept before (fill) is read no more.
alter table workspace_mirrors add column carried text[] not null default '{}';
