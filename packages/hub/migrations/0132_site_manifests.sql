-- A public site is one manifest (VAN-3089). Each send of a site keeps
-- what it was built from: each document as drawn, by the hash of the
-- drawing kept in the blob store, and the files it sent, by hash. The
-- next send redraws only a document whose inputs changed, and back
-- sends an earlier manifest again. A dark send keeps no recipe.
create table site_manifests (
  id text primary key,
  org_id text not null references orgs(id),
  publication_id text not null references publications(id) on delete cascade,
  act text not null check (act in ('publish', 'pull', 'dark', 'back')),
  recipe jsonb,
  files jsonb not null,
  from_manifest text,
  who text not null,
  created_at timestamptz not null default now()
);
create index site_manifests_publication on site_manifests (publication_id, created_at desc);

-- What a steward pulled off a bundle's sites, and holds off them until a
-- steward releases it: a workspace, a document, or one page of one.
create table site_holds (
  bundle_id text not null references bundles(id) on delete cascade,
  address text not null,
  workspace_id text not null references workspaces(id) on delete cascade,
  document_id text references documents(id) on delete cascade,
  page text,
  who text not null,
  at timestamptz not null default now(),
  primary key (bundle_id, address)
);
