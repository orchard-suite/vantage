-- Each practice a reader did to the end on a guide's page (VAN-5098), by the
-- name its guide gives it. A practice is one task done on a copy of the screen.
-- A page keeps what its features open on as words too, so a change to one can be
-- named, and the version of the agent or tool it is about that it was last right of.
-- locks: guide_pages, guide_readers
alter table guide_pages add column door_list text[], add column version int;
alter table guide_readers add column practices text[] not null default '{}';
