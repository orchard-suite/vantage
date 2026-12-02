-- A goal's link up carries its share of that parent (VAN-3104), and a
-- goal may hold several part-of links. The links of an item keep the
-- order they were made in, so its first parent stays its place in the
-- tree.
alter table item_links add column share real check (share >= 0 and share <= 100);
alter table item_links add column ord bigint generated always as identity;
