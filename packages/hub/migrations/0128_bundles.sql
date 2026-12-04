-- A bundle shares chosen knowledge with people outside its workspaces (VAN-3049).
--
-- A bundle is a thing (VAN-3045): its id is its row in things, kind
-- 'bundle'. Its members are workspaces, folders, documents, pages, other
-- bundles, and item queries (VAN-3042), from one or more workspaces. Its
-- audience is people, teams, scopes, the organization, or the public
-- (VAN-3089). A reader the audience names reads each member live, under
-- the guard of VAN-2012: nothing restricted or marked sensitive, and a held
-- version's last passed one.

create table bundles (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  slug text not null,
  name text not null,
  -- For people, and a short one for agents.
  description text not null default '',
  summary text not null default '',
  -- Each: {"kind": "user" | "team", "id": "..."}.
  stewards jsonb not null default '[]',
  -- Each: {"kind": "user" | "team" | "scope", "id": "..."} or {"kind": "org"} or {"kind": "public"}.
  audience jsonb not null default '[]',
  -- The Library lists it to the whole organization, to browse and ask to
  -- read, beside the audience that reads it.
  listed boolean not null default false,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, slug)
);

create table bundle_members (
  bundle_id text not null references bundles(id) on delete cascade,
  kind text not null check (kind in ('workspace', 'folder', 'document', 'page', 'bundle', 'query')),
  -- A workspace, folder, document, page, or bundle by its id; a query by its text.
  target text not null,
  -- Where it lives; none for a bundle or a query.
  workspace_id text references workspaces(id) on delete cascade,
  position int not null default 0,
  added_by text not null,
  added_at timestamptz not null default now(),
  primary key (bundle_id, kind, target)
);
create index bundle_members_workspace on bundle_members (workspace_id);

-- A frozen copy for an audience that needs one: each document at the version it had.
create table bundle_editions (
  bundle_id text not null references bundles(id) on delete cascade,
  edition int not null,
  -- {"<document id>": "<version id>"}
  versions jsonb not null,
  note text not null default '',
  published_by text not null,
  published_at timestamptz not null default now(),
  primary key (bundle_id, edition)
);

-- A person who joined, asked to join, or hears what changes.
create table bundle_people (
  bundle_id text not null references bundles(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  kind text not null check (kind in ('joined', 'asked', 'subscribed')),
  note text not null default '',
  at timestamptz not null default now(),
  primary key (bundle_id, user_id, kind)
);

-- Whether a bundle's audience names a reader: by person, by team, by a scope
-- whose groups (or those of a scope under it) hold one of their teams, or the
-- whole organization. The public is everyone, and the hub still asks each
-- reader to sign in.
create function bundle_reaches(b text, who text, teams text[]) returns boolean language sql stable as $$
  select exists (
    select 1 from bundles x, jsonb_array_elements(x.audience) e
     where x.id = b and (
       e->>'kind' in ('org', 'public')
       or (e->>'kind' = 'user' and e->>'id' = who)
       or (e->>'kind' = 'team' and e->>'id' = any(teams))
       or (e->>'kind' = 'scope' and exists (
         with recursive under(id) as (
           select e->>'id' union select s.id from scopes s join under u on s.parent = u.id where s.org_id = x.org_id
         )
         select 1 from scopes s, unnest(s.groups) g(name) join teams t on t.org_id = x.org_id and t.external_group = g.name
          where s.org_id = x.org_id and s.id in (select id from under) and t.id = any(teams)
       ))
     )
  )
$$;

-- The bundles a reader reads: those whose audience names them, and every
-- bundle one of those holds, at any depth.
create function bundles_of(who text, teams text[]) returns table (id text) language sql stable as $$
  with recursive held(id, depth) as (
    select b.id, 0 from bundles b where bundle_reaches(b.id, who, teams)
    union
    select m.target, h.depth + 1 from bundle_members m join held h on m.bundle_id = h.id where m.kind = 'bundle' and h.depth < 16
  )
  select distinct id from held
$$;

-- Whether a reader opens a workspace in their own right: they own it, a
-- grant names them, their team, or the organization, or they read the
-- whole estate. Anyone else who reaches it does so through a bundle.
create function workspace_granted(ws text, who text, teams text[]) returns boolean language sql stable as $$
  select exists (select 1 from workspaces w where w.id = ws and w.owner_user_id = who)
      or exists (select 1 from grants g join workspaces w on w.id = g.workspace_id where g.workspace_id = ws and (
           (g.subject_kind = 'org' and g.subject_id = w.org_id) or (g.subject_kind = 'user' and g.subject_id = who) or (g.subject_kind = 'team' and g.subject_id = any(teams))))
      or exists (select 1 from users u where u.id = who and (u.is_admin or u.is_reader))
$$;

-- Whether a bundle the reader reads holds a document: itself, a page of it,
-- its workspace, or a folder above it.
create function bundle_holds_document(doc text, who text, teams text[]) returns boolean language plpgsql stable as $$
declare
  ws text;
  f text;
  seen int := 0;
begin
  select workspace_id, folder_id into ws, f from documents where id = doc;
  if exists (
    select 1 from bundle_members m where m.bundle_id in (select id from bundles_of(who, teams)) and (
      (m.kind = 'document' and m.target = doc)
      or (m.kind = 'workspace' and m.target = ws)
      or (m.kind = 'page' and exists (select 1 from things t where t.id = m.target and t.home_id = doc and t.deleted_at is null))
    )
  ) then return true; end if;
  while f is not null and seen < 64 loop
    if exists (select 1 from bundle_members m where m.kind = 'folder' and m.target = f and m.bundle_id in (select id from bundles_of(who, teams))) then return true; end if;
    select parent_id into f from folders where id = f;
    seen := seen + 1;
  end loop;
  return false;
end
$$;

-- Whether a bundle the reader reads holds a document whole: itself, its
-- workspace, or a folder above it, not only some of its pages.
create function bundle_holds_whole(doc text, who text, teams text[]) returns boolean language plpgsql stable as $$
declare
  ws text;
  f text;
  seen int := 0;
begin
  select workspace_id, folder_id into ws, f from documents where id = doc;
  if exists (
    select 1 from bundle_members m where m.bundle_id in (select id from bundles_of(who, teams))
       and ((m.kind = 'document' and m.target = doc) or (m.kind = 'workspace' and m.target = ws))
  ) then return true; end if;
  while f is not null and seen < 64 loop
    if exists (select 1 from bundle_members m where m.kind = 'folder' and m.target = f and m.bundle_id in (select id from bundles_of(who, teams))) then return true; end if;
    select parent_id into f from folders where id = f;
    seen := seen + 1;
  end loop;
  return false;
end
$$;

-- Whether a thing is marked sensitive, itself or through what holds it.
create function document_sensitive(doc text) returns boolean language plpgsql stable as $$
declare
  ws text;
  f text;
  seen int := 0;
begin
  select workspace_id, folder_id into ws, f from documents where id = doc;
  if exists (select 1 from sensitive_marks where (target_kind = 'document' and target_id = doc) or (target_kind = 'workspace' and target_id = ws)) then return true; end if;
  while f is not null and seen < 64 loop
    if exists (select 1 from sensitive_marks where target_kind = 'folder' and target_id = f) then return true; end if;
    select parent_id into f from folders where id = f;
    seen := seen + 1;
  end loop;
  return false;
end
$$;

-- A document is kept from a reader when a restriction keeps it, or when
-- the reader reaches its workspace only through a bundle and no bundle of
-- theirs holds it, or it is marked sensitive. A workspace with no
-- restriction and in no bundle answers at once.
create or replace function document_hidden(doc text, who text, teams text[]) returns boolean language plpgsql stable as $$
declare
  ws text;
  f text;
  seen int := 0;
begin
  select workspace_id, folder_id into ws, f from documents where id = doc;
  if ws is null then return false; end if;
  if exists (select 1 from bundle_members where workspace_id = ws) and not workspace_granted(ws, who, teams) then
    if not bundle_holds_document(doc, who, teams) or document_sensitive(doc) then return true; end if;
  end if;
  if not exists (select 1 from restrictions where workspace_id = ws) then return false; end if;
  if restricted_from('document', doc, who, teams) then return true; end if;
  while f is not null and seen < 64 loop
    if restricted_from('folder', f, who, teams) then return true; end if;
    select parent_id into f from folders where id = f;
    seen := seen + 1;
  end loop;
  return false;
end
$$;

-- A bundle's notice is told to a person and belongs to no one workspace:
-- a bundle changed, for those who follow it, and someone asks to read it,
-- for its stewards.
alter table notifications alter column workspace_id drop not null;
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof',
  'bundle', 'bundle-ask'
));
