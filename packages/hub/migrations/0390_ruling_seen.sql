-- A ruling pressed on a page is refused when the record was rewritten after
-- the page was read. The page says its place in the feed, so each revision
-- takes its own place from the same sequence. A revision from before now has
-- none, and reads as older than any page.
alter table decision_revisions add column position bigint;
alter table decision_revisions alter column position set default nextval('item_events_position_seq');
analyze decision_revisions;
