-- A reader who holds one bundle and nothing else (VAN-3089).
--
-- A bundle published as a site is read by the public: no grant names
-- them, no restriction names them, and they hold that bundle alone, with
-- every bundle it holds. access_view and document_hidden take that bundle
-- as `only_bundle`; with it, every workspace the read covers is reached
-- through the bundle, so the one rule of VAN-2012 decides what the site
-- carries: what the bundle holds, less what is restricted or sensitive.

drop function document_hidden(text, text, text[]);
drop function access_view(text[], text, text[]);

create function access_view(spaces text[], who text, teams text[], only_bundle text default null) returns access_view language sql stable as $$
  with recursive
  kept as (
    select r.workspace_id as ws, r.target_kind as kind, r.target_id as target from restrictions r
     where r.workspace_id = any(spaces) and r.target_kind in ('folder', 'document')
       and not exists (
         select 1 from jsonb_array_elements(r.readers) e
          where (e->>'kind' = 'user' and e->>'id' = who) or (e->>'kind' = 'team' and e->>'id' = any(teams))
       )
  ),
  kept_folders(id, depth) as (
    select target, 0 from kept where kind = 'folder'
    union all
    select f.id, k.depth + 1 from folders f join kept_folders k on f.parent_id = k.id where k.depth < 64
  ),
  through as (
    select distinct m.workspace_id as ws from bundle_members m
     where only_bundle is null and m.workspace_id = any(spaces) and not workspace_granted(m.workspace_id, who, teams)
    union
    select ws from unnest(spaces) ws where only_bundle is not null
  ),
  readers_bundles(id, depth) as (
    select b.id, 0 from bundles_of(who, teams) b where only_bundle is null and exists (select 1 from through)
    union
    select only_bundle, 0 where only_bundle is not null
    union
    select m.target, r.depth + 1 from bundle_members m join readers_bundles r on m.bundle_id = r.id where only_bundle is not null and m.kind = 'bundle' and r.depth < 16
  ),
  held as (
    select m.kind, m.target from bundle_members m
     where m.workspace_id in (select ws from through) and m.bundle_id in (select id from readers_bundles)
  ),
  held_folders(id, depth) as (
    select target, 0 from held where kind = 'folder'
    union all
    select f.id, h.depth + 1 from folders f join held_folders h on f.parent_id = h.id where h.depth < 64
  ),
  marks as (
    select s.target_kind as kind, s.target_id as target from sensitive_marks s
     where s.workspace_id in (select ws from through) and s.target_kind in ('workspace', 'folder', 'document')
  ),
  marked_folders(id, depth) as (
    select target, 0 from marks where kind = 'folder'
    union all
    select f.id, m.depth + 1 from folders f join marked_folders m on f.parent_id = m.id where m.depth < 64
  )
  select row(
    id_set(array(select ws from kept union select ws from through)),
    id_set(array(select target from kept where kind = 'document')),
    id_set(array(select id from kept_folders)),
    id_set(array(select ws from through)),
    id_set(array(select target from held where kind = 'workspace')),
    id_set(array(select target from held where kind = 'document')),
    id_set(array(select t.home_id from things t where t.id in (select target from held where kind = 'page') and t.deleted_at is null)),
    id_set(array(select target from held where kind = 'page')),
    id_set(array(select id from held_folders)),
    id_set(array(select target from marks where kind = 'workspace')),
    id_set(array(select target from marks where kind = 'document')),
    id_set(array(select id from marked_folders))
  )::access_view
$$;

create function document_hidden(doc text, who text, teams text[], only_bundle text default null) returns boolean language sql stable as $$
  select coalesce((
    select not document_shown(d.id, d.workspace_id, d.folder_id, v)
      from documents d, lateral access_view(array[d.workspace_id], who, teams, only_bundle) v
     where d.id = doc
  ), false)
$$;
