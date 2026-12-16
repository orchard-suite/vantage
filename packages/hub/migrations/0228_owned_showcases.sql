-- The day reads a person's own items touched since it began that hold a
-- showcase. Few items hold one; this index holds only those, so a day of
-- many touched items reads none of the rest.
create index item_rows_owned_showcase on item_rows (org_id, owner_id, updated_at) where discarded is null and owner_kind = 'user' and showcase is not null;
