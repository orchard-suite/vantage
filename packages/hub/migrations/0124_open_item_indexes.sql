-- Most of a busy hub's items are done ones a tracker mirrors in, so the
-- Desk, the rail, and the people pages read the few open items, a person's
-- watches, and resumed claims through indexes of their own, never by
-- reading every item.
create index items_open on item_rows (org_id, updated_at desc) where class <> 'done' and discarded is null;
create index items_watchers on item_rows using gin (watchers) where discarded is null;
create index items_resume on item_rows (resume_until) where resume_until is not null and discarded is null;
create index items_first_state on item_rows (org_id, state_since) where discarded is null;
create index items_first_created on item_rows (org_id, created_at) where discarded is null;
-- The first event of an organization, and events since a time, read by time.
create index item_events_at on item_events (org_id, at);
