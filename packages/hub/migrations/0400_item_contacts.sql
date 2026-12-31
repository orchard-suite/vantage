-- A customer's contact details on a request a tracker brought (VAN-3155
-- point 18), kept only in a restricted space. The values live here and
-- nowhere else: no label, no search index, and no event holds one, so they
-- go whole when the space stops being restricted or the item is erased.
-- A new item's row is written after them in the same transaction, so the tie
-- is checked at its end.
-- locks: item_rows
create table item_contacts (
  item_id text primary key references item_rows(id) on delete cascade deferrable initially deferred,
  details jsonb not null,
  updated_at timestamptz not null default now()
);
