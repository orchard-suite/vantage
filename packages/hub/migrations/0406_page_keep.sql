-- A page knows how fresh it is and who keeps it (VAN-3047).
--
--   links.rel 'embed'  a thing a page embeds, by the thing's own id, so a
--                      rename never breaks it
--   links.rel 'names'  an item or a record a page's words name
--   links.since        when the source first said it: what the target did
--                      before that never makes the page stale
--   page_keep          one row for each document that holds pages: who
--                      keeps it, who last read it whole and when, and each
--                      reason it may be out of date, worked out when
--                      something changed and never on a read
--   page_events        each act on a page's keeping, never changed
-- locks: documents, links, users, orgs
alter table links drop constraint links_rel_check;
alter table links add constraint links_rel_check check (rel in ('cites', 'box', 'link', 'figure', 'beside', 'embed', 'names'));
alter table links add column since timestamptz not null default now();
update links l set since = v.created_at from versions v where v.id = l.version_id;

create table page_keep (
  document_id text primary key references documents(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  -- Set by a person; null is whoever made the document.
  owner_id text references users(id) on delete set null,
  -- Whether the owner's agents may propose the change a stale page needs.
  agents boolean not null default false,
  -- Days a read of the page holds; 0 is for good, null is its space's default.
  window_days int check (window_days >= 0),
  began_at timestamptz not null default now(),
  confirmed_at timestamptz,
  confirmed_by text references users(id) on delete set null,
  due_at timestamptz,
  -- Its evidence as the head records it, and the commits that moved past it.
  repository text,
  ties jsonb not null default '[]',
  moved jsonb not null default '[]',
  -- Each thing that changed under it: a commit, a record, an item, an embed.
  reasons jsonb not null default '[]',
  stale_since timestamptz,
  -- The version its embeds, its item keys, and its evidence were read from.
  read_version_id text
);
create index page_keep_org on page_keep (org_id);
create index page_keep_repository on page_keep (org_id, repository) where repository is not null;

create table page_events (
  id bigint generated always as identity primary key,
  org_id text not null references orgs(id) on delete cascade,
  document_id text not null references documents(id) on delete cascade,
  type text not null check (type in ('owner', 'agents', 'window', 'confirmed')),
  data jsonb not null default '{}',
  user_id text references users(id) on delete set null,
  -- The version it was said of.
  version_id text,
  at timestamptz not null default now()
);
create index page_events_document on page_events (document_id, id desc);

-- Every document that holds a page starts its window today: nobody is asked to confirm a page the day this lands.
insert into page_keep (document_id, org_id)
  select d.id, d.org_id from documents d
   where d.form in ('pages', 'guide')
      or (d.form in ('diagram', 'deck') and exists (select 1 from things t where t.home_id = d.id and t.kind = 'page' and t.deleted_at is null));

-- A deck's slides take ids of their own, as a page's headings have: the parts of each document with a deck are read again after the migrations.
update documents d set parts_version_id = null from versions v where v.id = d.head_version_id and v.yaml ~ 'kind:\s*deck';

analyze links;
analyze page_keep;
