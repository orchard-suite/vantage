-- Nothing leaves an area by a bundle (VAN-2033 point 6), nor a restricted
-- space (VAN-2023): what a bundle holds there opens to nobody through it,
-- however it came to hold it. A thing put in a bundle while it sat in an open
-- space closes the moment it moves into an area. The rest of the view is as
-- it was.
create or replace function access_view(spaces text[], who text, teams text[], only_bundle text default null) returns access_view language sql stable as $$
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
    select w.id from workspaces w
     where only_bundle is null and who <> '' and w.id = any(spaces) and w.settings ? 'help' and not workspace_granted(w.id, who, teams)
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
       and not exists (select 1 from workspaces w where w.id = m.workspace_id and (w.area_of is not null or w.level = 'restricted'))
    union all
    select 'document', help_document(ws, who, teams) from through where only_bundle is null and help_document(ws, who, teams) is not null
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
