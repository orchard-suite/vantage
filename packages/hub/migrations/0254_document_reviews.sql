-- Each document keeps its own review (Orchard decision 1008, point 3): the
-- draw of its head writes it, and the nightly net compares with it. A
-- version keeps its problem count beside its scores, so a draw that reuses
-- pictures knows it too.
alter table versions add column errors integer;

create table document_reviews (
  document_id text primary key references documents(id) on delete cascade,
  org_id text not null references orgs(id),
  workspace_id text not null,
  version_id text not null,
  errors integer not null,
  score real not null,
  drift integer not null,
  -- The grade of each bound box at the draw, as one digest: the net queues a draw when time turned one.
  freshness text not null,
  -- What wrote it: save, overlay, or release (an event), or net.
  by text not null,
  reviewed_at timestamptz not null default now()
);

-- When each repository last heard a push (vantage.forge.pushed): a head that moved with none heard since is a missed event.
create table forge_heard (
  org_id text not null references orgs(id),
  repository text not null,
  heard_at timestamptz not null default now(),
  primary key (org_id, repository)
);
