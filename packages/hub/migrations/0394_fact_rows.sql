-- The rows a mark reached that wait for the facts pass. A mark on a thing
-- many items read, such as a kind, is written out here once, and the pass
-- works the rows out a few at a time, so no transaction holds the items
-- for longer than a few of them take.
create table item_fact_rows (
  item_id text primary key
);
