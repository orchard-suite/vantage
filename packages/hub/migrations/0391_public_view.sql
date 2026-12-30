-- Who reads a request whole, and who reads its public view (VAN-3155).
-- locks: items, item_rows, item_named
-- A person a request names only as its asker, its approver, or its watcher
-- reads its public view, and so does an asker who owns it only for having
-- asked. Everyone else it names reads it whole. A row
-- for the space's filers says a request is open: everyone who may file
-- there reads its public view. Every request filed before this stays
-- private, as its asker was promised.
alter table item_rows add column open boolean not null default false;
create or replace view items as select * from item_rows where discarded is null;

alter table item_named add column reads text not null default 'whole' check (reads in ('whole', 'public'));
alter table item_named drop constraint item_named_subject_kind_check;
alter table item_named add constraint item_named_subject_kind_check check (subject_kind in ('user', 'team', 'filers'));

update item_named n set reads = 'public'
  from item_rows i join item_kinds k on k.id = i.kind_id
 where i.id = n.item_id and k.root = 'request'
   and (n.why in ('asker', 'asked') or (n.why = 'owner' and i.owner_kind = 'user' and i.owner_id = i.asker_id and n.subject_id = i.asker_id));
insert into item_named (item_id, subject_kind, subject_id, why, reads)
  select i.id, 'user', w.id, 'watcher', 'public'
    from item_rows i join item_kinds k on k.id = i.kind_id cross join lateral jsonb_array_elements_text(i.watchers) w (id)
   where k.root = 'request'
  on conflict do nothing;

analyze item_rows;
analyze item_named;
