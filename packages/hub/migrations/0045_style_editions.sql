-- A style's editions (VAN-3034). A style is a document with a style block;
-- the authors of its workspace are its stewards and publish it. An edition
-- names the version it was published from and never changes. A deck that
-- names the style draws in its newest edition, or the one it pins.
create table style_editions (
  org_id text not null references orgs(id),
  document_id text not null references documents(id) on delete cascade,
  edition int not null check (edition > 0),
  version_id text not null references versions(id),
  note text not null default '',
  published_by text,
  published_at timestamptz not null default now(),
  primary key (document_id, edition)
);
