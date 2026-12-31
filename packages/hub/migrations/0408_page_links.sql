-- A page's link to a page file (`projects/plan.md`) opens the document that
-- holds that page. The link keeps its words, so the index keeps where it
-- leads now: a `link` whose written_as is `path:` and the path, with no
-- target while no page is there. A page that is filed, renamed, moved,
-- added, or taken away can change where every such link of its space leads,
-- so each of those queues one pass over the space's links, and only where
-- the organization has any.
-- locks: documents, folders, things, links
create index links_paths on links (org_id) where rel = 'link' and written_as like 'path:%';

create function page_links_due(org text, space text) returns void language plpgsql as $$
begin
  if space is null or not exists (select 1 from links where org_id = org and rel = 'link' and written_as like 'path:%') then
    return;
  end if;
  insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
    values (md5(random()::text || clock_timestamp()::text), org, 'page-links', jsonb_build_object('workspace', space), now(), 3, 'page-links:' || space)
    on conflict (dedupe_key) where state = 'queued' do nothing;
end;
$$;

create function page_links_moved() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' then
    perform page_links_due(old.org_id, old.workspace_id);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.workspace_id is distinct from old.workspace_id) then
    perform page_links_due(new.org_id, new.workspace_id);
  end if;
  return null;
end;
$$;

create trigger page_links_documents after update of folder_id, slug, workspace_id on documents for each row
  when (old.folder_id is distinct from new.folder_id or old.slug is distinct from new.slug or old.workspace_id is distinct from new.workspace_id)
  execute function page_links_moved();
create trigger page_links_documents_gone after delete on documents for each row execute function page_links_moved();
create trigger page_links_folders after update of name, slug, parent_id on folders for each row
  when (old.name is distinct from new.name or old.slug is distinct from new.slug or old.parent_id is distinct from new.parent_id)
  execute function page_links_moved();
create trigger page_links_pages after insert on things for each row when (new.kind = 'view' and new.path is not null) execute function page_links_moved();
create trigger page_links_pages_moved after update of name, path, deleted_at on things for each row
  when (new.kind = 'view' and (old.name is distinct from new.name or old.path is distinct from new.path or old.deleted_at is distinct from new.deleted_at))
  execute function page_links_moved();

-- The links pages already held are read once, a batch at a time, once the release that knows the job has taken over.
insert into jobs (id, org_id, kind, payload, run_at, max_attempts)
  select md5(random()::text || clock_timestamp()::text || o.id), o.id, 'page-links', '{"after": ""}'::jsonb, now() + interval '10 minutes', 3 from orgs o
   where exists (select 1 from documents where org_id = o.id);
