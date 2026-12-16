-- Reads of the items view by kind filter on the kind and on not discarded.
-- With no index that holds both, the planner can read a partial index whole
-- only for its predicate; this one answers both from the kind.
create index item_rows_kind_live on item_rows (kind_id) where discarded is null;
