-- A person's day finds the showcases made for them among their own items
-- touched since the day began, never among every item the organization
-- touched (VAN-3122: the log is then read by item).
create index item_rows_owned on item_rows (org_id, owner_id, updated_at) where discarded is null and owner_kind = 'user';
