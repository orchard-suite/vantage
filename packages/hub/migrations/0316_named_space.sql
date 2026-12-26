-- locks: item_rows, item_named
-- Each name on an item keeps the item's space, so a read that takes what a
-- worker keeps for the spaces a reader may open (src/program/cells.ts)
-- finds by index whether the reader is named on an item in a space they
-- do not hold, however many items name them.
alter table item_named add column workspace_id text;
update item_named n set workspace_id = i.workspace_id from item_rows i where i.id = n.item_id;
create index item_named_subject_space on item_named (subject_kind, subject_id, workspace_id);

create function item_named_space() returns trigger language plpgsql as $$
begin
  new.workspace_id := (select workspace_id from item_rows where id = new.item_id);
  return new;
end $$;
create trigger item_named_space before insert on item_named for each row execute function item_named_space();

create function item_named_moved() returns trigger language plpgsql as $$
begin
  update item_named set workspace_id = new.workspace_id where item_id = new.id;
  return null;
end $$;
create trigger item_named_moved after update of workspace_id on item_rows for each row
  when (old.workspace_id is distinct from new.workspace_id) execute function item_named_moved();

analyze item_named;
