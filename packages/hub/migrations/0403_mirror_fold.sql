-- A team that leaves its tracker moves its work into its own space
-- (VAN-3209). The mirror's owner switches over, and a job carries every
-- item, type, board, dashboard, and page from the mirror into its sister,
-- then archives the empty mirror.
--
--   folding_at, folding_by  the move is under way, and who began it. The
--                           mirror stays live, so nobody writes in it.
--   fold_moving             its things have begun to move, so its
--                           connector writes nothing more.
--   fold_error              what stopped it, for its owner to settle and
--                           switch over again.
--   workspaces.folded_into  where an archived mirror's things are now, so
--                           its old links lead there.
-- locks: workspaces, item_kinds, workspace_mirrors
alter table workspaces add column folded_into text references workspaces(id) on delete set null;
create index workspaces_folded on workspaces (folded_into) where folded_into is not null;
alter table workspace_mirrors
  add column folding_at timestamptz,
  add column folding_by text,
  add column fold_moving boolean not null default false,
  add column fold_error text;

-- A kind answers to every address it had, so a query, a board, or a
-- dashboard that names an old one still finds its items. An address
-- another kind takes later is that kind's.
alter table item_kinds add column was text[] not null default '{}';
create function kind_was() returns trigger language plpgsql as $$
begin
  if new.address is distinct from old.address then
    new.was := array_remove(array_remove(new.was, old.address), new.address) || old.address;
  end if;
  return new;
end;
$$;
create trigger kind_was before update of address on item_kinds for each row execute function kind_was();
create function kind_address_taken() returns trigger language plpgsql as $$
begin
  update item_kinds set was = array_remove(was, new.address) where org_id = new.org_id and id <> new.id and new.address = any(was);
  return null;
end;
$$;
create trigger kind_address_made after insert on item_kinds for each row execute function kind_address_taken();
create trigger kind_address_moved after update of address on item_kinds for each row when (old.address is distinct from new.address) execute function kind_address_taken();

-- The addresses kinds left before now, from the places their documents held.
update item_kinds k set was = h.was
  from (
    select k2.id, array_agg(distinct sp.slug || '/' || a.name) as was
      from item_kinds k2
      join thing_aliases a on a.thing_id = k2.document_id and a.kind = 'document'
      join workspaces sp on sp.id = a.home_id
     where not exists (select 1 from item_kinds x where x.org_id = k2.org_id and x.address = sp.slug || '/' || a.name)
     group by k2.id
  ) h
 where h.id = k.id;

analyze item_kinds;
analyze workspaces;
