-- locks: item_rows, item_facts
-- The horizon is worked out (VAN-3211, One when): work in a running plan
-- is now, in a draft plan is next, and in no plan is later. It is a kept
-- fact beside where each item stands, written by the facts model, whose
-- new shape works every row out again. A search for one horizon reads it
-- by this index.
alter table item_facts add column horizon text;
create index item_facts_horizon on item_facts (org_id, horizon) where horizon is not null;
analyze item_facts;
-- The labels from before move into plans by the check's net; this finds
-- the organizations that still hold one, and holds nothing once they moved.
create index item_rows_horizon_label on item_rows (org_id) where labels ? 'horizon';
