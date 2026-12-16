-- A kind's root names what its items are: a goal, a task, an order. Reads
-- filter on it often, and reading it from the definition opens each kind's
-- whole document; the column keeps it beside the row, with an index.
alter table item_kinds add column root text generated always as (coalesce(definition ->> 'root', definition ->> 'base')) stored;
create index item_kinds_root on item_kinds (root);
analyze item_kinds;
