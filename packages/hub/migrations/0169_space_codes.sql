-- A space holds one key code and one counter for its work (VAN-3144). A
-- series is a counter; a code names it. An item stores its series and its
-- number, and its key is the series' code and that number.
--
--   key_series  one counter. A space keeps one for its work
--               (workspaces.series_id). A kind keeps one of its own
--               (item_kinds.series_id) only while it mirrors a tracker,
--               whose tickets bring their own numbers, or until the hub
--               moves its items to their space's code.
--   key_codes   every code a series ever had. The one with no retired_at
--               is its code now. A retired code still finds every item it
--               named, and nothing else ever takes it.
--
-- A kind holds no prefix. It is named by its address: its space's slug and
-- its document's. The Tasks and Work lists ship with the hub, so their
-- kinds have no document.

create table key_series (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  next_number int not null default 1,
  created_at timestamptz not null default now()
);
create index key_series_workspace on key_series (workspace_id);

create table key_codes (
  org_id text not null references orgs(id) on delete cascade,
  code text not null,
  -- The series whose items it names now.
  series_id text not null references key_series(id) on delete cascade,
  -- The home its numbers are looked up in (things, thing_aliases): the
  -- series itself, or the series a retired code named before its items
  -- were moved to this one.
  home_id text not null,
  -- The kind whose list the code once read, when it was a kind's prefix.
  kind_id text references item_kinds(id) on delete set null,
  retired_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (org_id, code)
);
create unique index key_codes_current on key_codes (series_id) where retired_at is null;
create index key_codes_series on key_codes (series_id);

alter table workspaces add column series_id text references key_series(id) on delete set null;
alter table item_kinds add column series_id text references key_series(id) on delete set null;

-- Every kind's numbers as they stand: a series of its own, under its old
-- prefix, with the kind's own id, so every place an item holds or held
-- (things, thing_aliases) stays as written.
insert into key_series (id, org_id, workspace_id, next_number, created_at)
  select id, org_id, workspace_id, next_number, created_at from item_kinds;
insert into key_codes (org_id, code, series_id, home_id, kind_id, created_at)
  select org_id, prefix, id, id, id, created_at from item_kinds;
update item_kinds set series_id = id;

drop view items;
alter table item_rows add column series_id text references key_series(id);
update item_rows set series_id = kind_id;
alter table item_rows alter column series_id set not null;
alter table item_rows drop constraint items_kind_id_number_key;
alter table item_rows add constraint item_rows_series_number unique (series_id, number);
create index item_rows_kind_number on item_rows (kind_id, number);

-- The key is an index the hub derives, like an item's search words: the
-- series' code and the item's number. No write sets it.
create function item_key() returns trigger language plpgsql as $$
declare
  c text;
begin
  select code into c from key_codes where series_id = new.series_id and retired_at is null;
  if c is null then
    raise exception 'series % has no code', new.series_id;
  end if;
  new.key := c || '-' || new.number;
  return new;
end;
$$;
create trigger item_rows_key before insert or update of series_id, number, key on item_rows for each row execute function item_key();

-- A series takes a code: every key under it follows.
create function key_code_set() returns trigger language plpgsql as $$
begin
  if new.retired_at is null then
    update item_rows set key = new.code || '-' || number where series_id = new.series_id and key is distinct from new.code || '-' || number;
  end if;
  return null;
end;
$$;
create trigger key_codes_set after insert or update of retired_at, series_id, code on key_codes for each row execute function key_code_set();

create view items as select * from item_rows where discarded is null;

-- Every key an item holds or held, so a key typed long ago still finds its
-- item, and an item answers to a key a release or a commit wrote down. The
-- hub derives it: a row is added whenever an item's key changes, and none
-- is taken away. A key held twice names the item that holds it now.
create table item_keys (
  org_id text not null references orgs(id) on delete cascade,
  key text not null,
  item_id text not null references item_rows(id) on delete cascade,
  primary key (org_id, key)
);
create index item_keys_item on item_keys (item_id);
insert into item_keys (org_id, key, item_id) select org_id, key, id from item_rows;
insert into item_keys (org_id, key, item_id)
  select a.org_id, c.code || '-' || a.name, a.thing_id from thing_aliases a join key_codes c on c.org_id = a.org_id and c.home_id = a.home_id join item_rows i on i.id = a.thing_id
   where a.kind = 'item'
  on conflict do nothing;
create function item_key_held() returns trigger language plpgsql as $$
begin
  insert into item_keys (org_id, key, item_id) values (new.org_id, new.key, new.id) on conflict (org_id, key) do update set item_id = excluded.item_id;
  return null;
end;
$$;
create trigger item_rows_key_made after insert on item_rows for each row execute function item_key_held();
create trigger item_rows_key_moved after update on item_rows for each row when (old.key is distinct from new.key) execute function item_key_held();

-- An item's home is its series, and its name there its number.
create or replace function things_item() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into things (id, org_id, kind, home_id, name, workspace_id, created_at) values (new.id, new.org_id, 'item', new.series_id, new.number::text, new.workspace_id, new.created_at) on conflict (id) do nothing;
  elsif tg_op = 'UPDATE' then
    perform thing_moved(new.id, new.org_id, 'item', old.series_id, old.number::text, new.series_id, new.number::text);
    if old.workspace_id <> new.workspace_id then
      update things set workspace_id = new.workspace_id where id = new.id;
      perform things_rehome(new.id, new.workspace_id);
    end if;
  else
    perform things_gone(old.id);
  end if;
  return null;
end;
$$;
drop trigger things_items on item_rows;
create trigger things_items after insert or delete or update of series_id, number, workspace_id on item_rows for each row execute function things_item();

-- A kind's name is its address. A list the hub ships has no document:
-- `builtin` names the shipped kind it is.
alter table item_kinds add column address text;
alter table item_kinds add column builtin text;
update item_kinds k set address = w.slug || '/' || d.slug from workspaces w, documents d where w.id = k.workspace_id and d.id = k.document_id;
alter table item_kinds alter column address set not null;
alter table item_kinds add constraint item_kinds_address unique (org_id, address);
alter table item_kinds alter column document_id drop not null;
alter table item_kinds add constraint item_kinds_source check ((document_id is null) <> (builtin is null));
-- A display, a board's views, and a pinned board are kept by place: a
-- space's slug and the list's name in it, which was the kind's prefix and
-- is now its slug.
create function place_renamed(j jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(coalesce((select split_part(e.key, '/', 1) || '/' || split_part(k.address, '/', 2) from item_kinds k join workspaces w on w.id = k.workspace_id where w.slug = split_part(e.key, '/', 1) and k.prefix = split_part(e.key, '/', 2) limit 1), e.key), e.value), '{}'::jsonb) from jsonb_each(j) e
$$;
update workspaces set settings = jsonb_set(settings, '{displays}', place_renamed(settings -> 'displays')) where jsonb_typeof(settings -> 'displays') = 'object';
update workspaces set settings = jsonb_set(settings, '{boards}', place_renamed(settings -> 'boards')) where jsonb_typeof(settings -> 'boards') = 'object';
update workspaces w set settings = jsonb_set(w.settings, '{board}', to_jsonb(split_part(k.address, '/', 2))) from item_kinds k where k.workspace_id = w.id and k.prefix = w.settings ->> 'board';
update person_prefs set value = place_renamed(value) where name in ('display.view', 'board.view', 'display.list', 'display.board', 'display.backlog', 'display.timeline', 'display.path', 'display.table', 'display.tree') and jsonb_typeof(value) = 'object';
update org_prefs set value = place_renamed(value) where name in ('display.view', 'board.view', 'display.list', 'display.board', 'display.backlog', 'display.timeline', 'display.path', 'display.table', 'display.tree') and jsonb_typeof(value) = 'object';
drop function place_renamed(jsonb);

-- A definition names its base and its parts by id, so a rename breaks nothing.
update item_kinds k set definition = jsonb_set(k.definition - 'prefix', '{partIds}', coalesce((select jsonb_agg(p.id order by p.prefix) from item_kinds p where p.org_id = k.org_id and coalesce(k.definition -> 'parts', '[]'::jsonb) ? p.prefix), '[]'::jsonb));
update item_kinds k set definition = jsonb_set(k.definition, '{baseId}', to_jsonb(b.id)) from item_kinds b where b.org_id = k.org_id and b.prefix = k.definition ->> 'base';
alter table item_kinds drop column prefix;
alter table item_kinds drop column next_number;

create function kind_address_document() returns trigger language plpgsql as $$
begin
  update item_kinds k set address = w.slug || '/' || new.slug, workspace_id = new.workspace_id from workspaces w where k.document_id = new.id and w.id = new.workspace_id;
  return null;
end;
$$;
create trigger kind_address_documents after update of slug, workspace_id on documents for each row execute function kind_address_document();

create function kind_address_workspace() returns trigger language plpgsql as $$
begin
  update item_kinds k set address = new.slug || '/' || coalesce(d.slug, case k.builtin when 'task' then 'tasks' else 'work' end)
    from item_kinds x left join documents d on d.id = x.document_id
    where x.id = k.id and k.workspace_id = new.id;
  return null;
end;
$$;
create trigger kind_address_workspaces after update of slug on workspaces for each row execute function kind_address_workspace();

analyze item_rows;
analyze item_kinds;
analyze item_keys;
