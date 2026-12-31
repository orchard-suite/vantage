-- A search finds an item by letters anywhere in its title or its short
-- name, and by how its key begins. Only an index of three-letter pieces
-- answers that without reading every item, so the hub makes one where the
-- database has pg_trgm. A database without it, or a role that may not make
-- it, goes on without: a search finds the same items there, and reads
-- every one to do it.
-- locks: item_rows
do $$
begin
  create extension if not exists pg_trgm;
exception when others then
  raise notice 'pg_trgm could not be made, so a search reads every item: %', sqlerrm;
end $$;

-- A save puts its words on a short list that a search also reads, and the
-- list is folded into the index before it grows long enough to slow one.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_trgm') then
    create index item_rows_typed on item_rows using gin (key gin_trgm_ops, title gin_trgm_ops, (labels ->> 'short') gin_trgm_ops)
      with (gin_pending_list_limit = 512) where discarded is null;
  end if;
end $$;

-- The tags a search names and counts sit on the items that carry any, and
-- most items carry none.
create index item_rows_tagged on item_rows (org_id, workspace_id) where tags <> '{}' and discarded is null;
analyze item_rows;
