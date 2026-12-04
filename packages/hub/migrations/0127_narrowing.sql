-- Access narrows inside a workspace (VAN-2012).
--
-- A restriction keeps a folder, a document, a page, or a section to the
-- people and teams it names, among those the workspace already lets in.
-- Everyone else finds no trace of it: no list, search, count, embed, feed,
-- or text verb names it. A thing under a restricted folder, or a section of
-- a restricted page, is restricted with it.
--
-- A sensitive mark keeps a workspace, folder, document, page, or section
-- out of every bundle (VAN-3049): a bundle reader sees a page with its
-- sensitive sections withheld and marked so.
--
-- A held version is one a save made that added text matching the
-- workspace's sensitive patterns. Bundle readers keep the version before
-- it until a steward passes it.
--
-- target_kind and target_id name the thing: a folder by its id, and a
-- workspace, document, page, or section by its id in things (VAN-3045).

create table restrictions (
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  target_kind text not null check (target_kind in ('folder', 'document', 'page', 'section')),
  target_id text not null,
  -- Each reader: {"kind": "user" | "team", "id": "..."}.
  readers jsonb not null default '[]',
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (target_kind, target_id)
);
create index restrictions_workspace on restrictions (workspace_id);

create table sensitive_marks (
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  target_kind text not null check (target_kind in ('workspace', 'folder', 'document', 'page', 'section')),
  target_id text not null,
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (target_kind, target_id)
);
create index sensitive_marks_workspace on sensitive_marks (workspace_id);

create table held_versions (
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  document_id text not null references documents(id) on delete cascade,
  version_id text not null,
  -- The version bundle readers keep meanwhile; null when the document had none passed.
  passed_version_id text,
  -- What matched and where: [{"pattern": "...", "place": "pages/x.md", "line": 12, "text": "..."}].
  matches jsonb not null,
  held_at timestamptz not null default now(),
  passed_by text,
  passed_at timestamptz,
  primary key (document_id, version_id)
);
create index held_versions_open on held_versions (workspace_id) where passed_at is null;

-- Whether a restriction on one thing keeps it from a reader: it names
-- readers and the reader is none of them, by person or by team.
create function restricted_from(kind text, target text, who text, teams text[]) returns boolean language sql stable as $$
  select exists (
    select 1 from restrictions r
     where r.target_kind = kind and r.target_id = target
       and not exists (
         select 1 from jsonb_array_elements(r.readers) e
          where (e->>'kind' = 'user' and e->>'id' = who) or (e->>'kind' = 'team' and e->>'id' = any(teams))
       )
  )
$$;

-- Whether a document is kept from a reader: restricted itself, or in a
-- restricted folder at any depth. A workspace with no restriction answers
-- at once.
create function document_hidden(doc text, who text, teams text[]) returns boolean language plpgsql stable as $$
declare
  ws text;
  f text;
  seen int := 0;
begin
  select workspace_id, folder_id into ws, f from documents where id = doc;
  if ws is null or not exists (select 1 from restrictions where workspace_id = ws) then return false; end if;
  if restricted_from('document', doc, who, teams) then return true; end if;
  while f is not null and seen < 64 loop
    if restricted_from('folder', f, who, teams) then return true; end if;
    select parent_id into f from folders where id = f;
    seen := seen + 1;
  end loop;
  return false;
end
$$;
