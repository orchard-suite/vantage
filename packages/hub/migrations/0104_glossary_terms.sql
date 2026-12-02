-- The terms of every glossary page (VAN-3099), written by each save of the
-- document that holds them, from the version it writes. The page is the
-- only source: nothing else writes a term. A term's scope is read from its
-- workspace's place in the scope tree when it is read, so a change to the
-- tree moves no row.
create table glossary_terms (
  document_id text not null references documents(id) on delete cascade,
  org_id text not null references orgs(id),
  -- The doc view whose page is the glossary, and the page's file (null for a page written in the YAML).
  view_id text not null,
  file text,
  -- owner, program, or workspace: where the glossary puts its terms.
  scope_mode text not null,
  -- The heading's anchor.
  term_id text not null,
  name text not null,
  aliases text[] not null default '{}',
  definition text not null default '',
  steward text,
  -- The steward's address, lower case, when their words name one: who may change the term.
  steward_address text,
  source text,
  status text,
  defined boolean not null default true,
  position integer not null,
  primary key (document_id, view_id, term_id)
);
create index glossary_terms_org on glossary_terms (org_id);
