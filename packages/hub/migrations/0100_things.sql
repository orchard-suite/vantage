-- Every thing the hub keeps has one permanent id and one alias history
-- (VAN-3045). A thing's place is its home (the thing or container it sits
-- in) and its name there:
--
--   workspace  home: its organization   name: its slug
--   document   home: its workspace      name: its slug
--   view, box  home: its document       name: its id in the model
--   page       home: its document       name: its doc view's id; path: its file
--   section    home: its page's thing   name: its heading's id
--   record     home: its registry       name: its number
--   item       home: its kind           name: its number
--   comment    home: its document or record   name: its own id
--
-- A rename, a renumber, or a move keeps the id and appends the old place
-- to thing_aliases, so every address a thing ever had still finds it. A
-- thing that is gone keeps its row with the time it went, so an old
-- address can say so. Workspaces, documents, records, items, and comments
-- keep their own rows' ids as their ids, and these triggers keep their
-- places here: no write path can forget. The parts of a document (views,
-- boxes, pages, sections) have no rows of their own; a save names them.

create table things (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  kind text not null check (kind in ('workspace', 'document', 'page', 'section', 'view', 'box', 'record', 'item', 'comment', 'bundle')),
  home_id text not null,
  name text not null,
  path text,
  -- The workspace it sits in, which decides who reaches it.
  workspace_id text,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index things_place on things (org_id, kind, home_id, name) where deleted_at is null;
create index things_home on things (home_id);
create index things_workspace on things (workspace_id);

create table thing_aliases (
  org_id text not null references orgs(id) on delete cascade,
  kind text not null,
  home_id text not null,
  name text not null,
  thing_id text not null references things(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (org_id, kind, home_id, name)
);
create index thing_aliases_thing on thing_aliases (thing_id);

-- The thing left its place for another: the old place becomes its alias,
-- and an alias of its own at the new place is taken back.
create function thing_moved(t_id text, t_org text, t_kind text, old_home text, old_name text, new_home text, new_name text) returns void language plpgsql as $$
begin
  if old_home = new_home and old_name = new_name then
    return;
  end if;
  delete from thing_aliases where org_id = t_org and kind = t_kind and home_id = new_home and name = new_name and thing_id = t_id;
  insert into thing_aliases (org_id, kind, home_id, name, thing_id) values (t_org, t_kind, old_home, old_name, t_id)
    on conflict (org_id, kind, home_id, name) do update set thing_id = excluded.thing_id, created_at = now();
  update things set home_id = new_home, name = new_name where id = t_id;
end;
$$;

-- What sits in a thing, at any depth, follows it to its workspace.
create function things_rehome(root text, ws text) returns void language sql as $$
  with recursive down(id) as (
    select id from things where home_id = root
    union
    select t.id from things t join down on t.home_id = down.id
  )
  update things set workspace_id = ws where id in (select id from down) and workspace_id is distinct from ws;
$$;

-- A thing that is gone, and everything in it.
create function things_gone(root text) returns void language sql as $$
  with recursive down(id) as (
    select root
    union
    select t.id from things t join down on t.home_id = down.id
  )
  update things set deleted_at = now() where id in (select id from down) and deleted_at is null;
$$;

create function things_workspace() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into things (id, org_id, kind, home_id, name, workspace_id, created_at) values (new.id, new.org_id, 'workspace', new.org_id, new.slug, new.id, new.created_at) on conflict (id) do nothing;
  elsif tg_op = 'UPDATE' then
    perform thing_moved(new.id, new.org_id, 'workspace', old.org_id, old.slug, new.org_id, new.slug);
  else
    perform things_gone(old.id);
  end if;
  return null;
end;
$$;

create function things_document() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into things (id, org_id, kind, home_id, name, workspace_id, created_at) values (new.id, new.org_id, 'document', new.workspace_id, new.slug, new.workspace_id, new.created_at) on conflict (id) do nothing;
  elsif tg_op = 'UPDATE' then
    perform thing_moved(new.id, new.org_id, 'document', old.workspace_id, old.slug, new.workspace_id, new.slug);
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

create function things_record() returns trigger language plpgsql as $$
declare
  ws text;
begin
  if tg_op = 'DELETE' then
    -- A discarded record frees its numbers (VAN-3023).
    delete from thing_aliases where thing_id = old.id;
    perform things_gone(old.id);
    return null;
  end if;
  select workspace_id into ws from decision_registries where id = new.registry_id;
  if tg_op = 'INSERT' then
    insert into things (id, org_id, kind, home_id, name, workspace_id, created_at) values (new.id, new.org_id, 'record', new.registry_id, new.number::text, ws, new.created_at) on conflict (id) do nothing;
  else
    perform thing_moved(new.id, new.org_id, 'record', old.registry_id, old.number::text, new.registry_id, new.number::text);
    if old.registry_id <> new.registry_id then
      update things set workspace_id = ws where id = new.id;
      perform things_rehome(new.id, ws);
    end if;
  end if;
  return null;
end;
$$;

create function things_registry() returns trigger language plpgsql as $$
begin
  update things set workspace_id = new.workspace_id where home_id = new.id and kind = 'record';
  perform things_rehome(t.id, new.workspace_id) from things t where t.home_id = new.id and t.kind = 'record';
  return null;
end;
$$;

create function things_item() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    insert into things (id, org_id, kind, home_id, name, workspace_id, created_at) values (new.id, new.org_id, 'item', new.kind_id, new.number::text, new.workspace_id, new.created_at) on conflict (id) do nothing;
  elsif tg_op = 'UPDATE' then
    perform thing_moved(new.id, new.org_id, 'item', old.kind_id, old.number::text, new.kind_id, new.number::text);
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

create function things_comment() returns trigger language plpgsql as $$
declare
  ws text;
begin
  if tg_op = 'DELETE' then
    perform things_gone(old.id);
    return null;
  end if;
  select workspace_id into ws from things where id = coalesce(new.document_id, new.decision_id);
  insert into things (id, org_id, kind, home_id, name, workspace_id, created_at) values (new.id, new.org_id, 'comment', coalesce(new.document_id, new.decision_id), new.id, ws, new.created_at) on conflict (id) do nothing;
  return null;
end;
$$;

-- Every thing that exists now.
insert into things (id, org_id, kind, home_id, name, workspace_id, created_at)
  select id, org_id, 'workspace', org_id, slug, id, created_at from workspaces;
insert into things (id, org_id, kind, home_id, name, workspace_id, created_at)
  select id, org_id, 'document', workspace_id, slug, workspace_id, created_at from documents;
insert into things (id, org_id, kind, home_id, name, workspace_id, created_at)
  select d.id, d.org_id, 'record', d.registry_id, d.number::text, r.workspace_id, d.created_at from decisions d join decision_registries r on r.id = d.registry_id;
insert into things (id, org_id, kind, home_id, name, workspace_id, created_at)
  select id, org_id, 'item', kind_id, number::text, workspace_id, created_at from items;
insert into things (id, org_id, kind, home_id, name, workspace_id, created_at)
  select c.id, c.org_id, 'comment', coalesce(c.document_id, c.decision_id), c.id, t.workspace_id, c.created_at from comments c join things t on t.id = coalesce(c.document_id, c.decision_id);

-- Every address a thing held before, from the tables this one replaces.
insert into thing_aliases (org_id, kind, home_id, name, thing_id, created_at)
  select d.org_id, 'record', a.registry_id, a.number::text, a.decision_id, a.created_at from decision_aliases a join decisions d on d.id = a.decision_id;
insert into thing_aliases (org_id, kind, home_id, name, thing_id, created_at)
  select d.org_id, 'document', a.workspace_id, a.slug, a.document_id, a.created_at from document_aliases a join documents d on d.id = a.document_id
  on conflict do nothing;
-- A view a split sent to another document: the view is a thing of that document now.
insert into things (id, org_id, kind, home_id, name, workspace_id)
  select distinct on (a.to_document_id, a.view_id) md5(random()::text || clock_timestamp()::text || a.to_document_id || a.view_id), d.org_id, 'view', a.to_document_id, a.view_id, d.workspace_id
    from view_aliases a join documents d on d.id = a.to_document_id
  on conflict do nothing;
insert into thing_aliases (org_id, kind, home_id, name, thing_id, created_at)
  select t.org_id, 'view', a.document_id, a.view_id, t.id, a.created_at from view_aliases a join things t on t.home_id = a.to_document_id and t.kind = 'view' and t.name = a.view_id and t.deleted_at is null
  on conflict do nothing;

drop table decision_aliases;
drop table document_aliases;
drop table view_aliases;

-- What the parts index last read, so the backfill reads only what it has not.
alter table documents add column parts_version_id text;

create trigger things_workspaces after insert or delete or update of slug on workspaces for each row execute function things_workspace();
create trigger things_documents after insert or delete or update of workspace_id, slug on documents for each row execute function things_document();
create trigger things_records after insert or delete or update of registry_id, number on decisions for each row execute function things_record();
create trigger things_registries after update of workspace_id on decision_registries for each row when (old.workspace_id is distinct from new.workspace_id) execute function things_registry();
create trigger things_items after insert or delete or update of kind_id, number, workspace_id on items for each row execute function things_item();
create trigger things_comments after insert or delete on comments for each row execute function things_comment();
