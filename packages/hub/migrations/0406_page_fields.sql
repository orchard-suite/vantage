-- A page says things about itself beside its words (VAN-3046).
--
--   folders.template        the page template of a folder: a page in it
--                           carries that template's fields
--   documents.archived      kept and no longer in use: out of the main list
--   documents.replaced_by_id  the document that took its place, by id, so a
--                           rename never breaks it; one that has it is
--                           archived
--   documents.for_agents    written for agents: out of the main list
--   page_updates            when each page of a document last changed and
--                           who changed it, taken from the version that did
--                           it. Its day and its person are kept here, so
--                           they outlive a version the clean-up takes
-- locks: documents, folders, users
alter table folders add column template text;
alter table documents
  add column archived boolean not null default false,
  add column for_agents boolean not null default false,
  add column replaced_by_id text references documents(id) on delete set null;
create index documents_replaced_by on documents (replaced_by_id) where replaced_by_id is not null;

create table page_updates (
  document_id text not null references documents(id) on delete cascade,
  view_id text not null,
  -- What the page said, as one hash: its title, its words, and its fields.
  digest text not null,
  version_id text not null,
  at timestamptz not null,
  user_id text references users(id) on delete set null,
  primary key (document_id, view_id)
);

analyze documents;
