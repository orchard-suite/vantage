-- What a reader may not see, worked out once a read, not once a row
-- (VAN-2012, VAN-3049).
--
-- access_view gathers, for a reader and the workspaces a read covers, the
-- few things the rule turns on: the documents and folders a restriction
-- keeps from them, the workspaces they reach only through a bundle, and
-- there what their bundles hold and what is marked sensitive. Each is a
-- short list of workspaces, folders, or documents, never every document.
-- document_shown then judges one document against it with array lookups
-- alone, so a list, a count, a search, and a read of one document all use
-- one rule at a cost that grows with folders, not documents.
--
-- The rule: a document is hidden when a restriction keeps it (itself or a
-- folder above it), or when the reader reaches its workspace only through
-- a bundle and either no bundle of theirs holds it (its workspace, a
-- folder above it, itself, or a page of it) or it is marked sensitive (its
-- workspace, a folder above it, or itself).

create type access_view as (
  narrowed jsonb,
  kept_documents jsonb,
  kept_folders jsonb,
  through jsonb,
  held_workspaces jsonb,
  held_documents jsonb,
  held_page_homes jsonb,
  held_pages jsonb,
  held_folders jsonb,
  marked_workspaces jsonb,
  marked_documents jsonb,
  marked_folders jsonb
);

-- A set of ids as a jsonb object, whose keys a row tests by binary search,
-- where an array would be scanned end to end for every row.
create function id_set(ids text[]) returns jsonb language sql immutable as $$
  select coalesce(jsonb_object_agg(x, true), '{}'::jsonb) from unnest(ids) x
$$;

create function access_view(spaces text[], who text, teams text[]) returns access_view language sql stable as $$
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
     where m.workspace_id = any(spaces) and not workspace_granted(m.workspace_id, who, teams)
  ),
  held as (
    select m.kind, m.target from bundle_members m
     where m.workspace_id in (select ws from through) and m.bundle_id in (select b.id from bundles_of(who, teams) b where exists (select 1 from through))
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

-- Whether a restriction keeps a document from the reader the view was made for.
create function document_restricted(doc text, folder text, v access_view) returns boolean language sql immutable as $$
  select v.kept_documents ? doc or coalesce(v.kept_folders ? folder, false)
$$;

-- Whether a bundle of the reader's holds a document whole: its workspace, a folder above it, or itself.
create function document_held_whole(doc text, ws text, folder text, v access_view) returns boolean language sql immutable as $$
  select v.held_workspaces ? ws or v.held_documents ? doc or coalesce(v.held_folders ? folder, false)
$$;

-- Whether the reader the view was made for sees a document. A document
-- in a workspace where nothing is narrowed for them passes on that alone.
create function document_shown(doc text, ws text, folder text, v access_view) returns boolean language sql immutable as $$
  select not v.narrowed ? ws
      or (
        not document_restricted(doc, folder, v)
        and (
          not v.through ? ws
          or (
            (document_held_whole(doc, ws, folder, v) or v.held_page_homes ? doc)
            and not (v.marked_workspaces ? ws or v.marked_documents ? doc or coalesce(v.marked_folders ? folder, false))
          )
        )
      )
$$;

-- A read of one document asks the same rule.
create or replace function document_hidden(doc text, who text, teams text[]) returns boolean language sql stable as $$
  select coalesce((
    select not document_shown(d.id, d.workspace_id, d.folder_id, v)
      from documents d, lateral access_view(array[d.workspace_id], who, teams) v
     where d.id = doc
  ), false)
$$;

drop function bundle_holds_whole(text, text, text[]);
drop function bundle_holds_document(text, text, text[]);
