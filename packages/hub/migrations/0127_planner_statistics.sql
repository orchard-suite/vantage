-- The rail counts each kind's items in the reader's spaces from this index
-- alone, never reading a wide item row.
create index item_rows_kind_count on item_rows (workspace_id, kind_id) where discarded is null;
-- A column added to a table that already holds rows has no statistics until
-- the table is analyzed again, and the planner then guesses that almost no
-- row passes a filter on it. Every read of items filters on discarded, so
-- these tables are analyzed now rather than when autovacuum next gets to them.
analyze item_rows;
analyze item_events;
analyze audit;
