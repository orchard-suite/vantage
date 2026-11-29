-- What a document's pages and decks name in the other documents of its
-- workspace (VAN-3040), written by every save of the document that names
-- them. A save of the document they name reads it to warn of each page it
-- breaks and to draw again the pages that read what it changed.
create table document_links (
  document_id text not null references documents(id) on delete cascade,
  target_document_id text not null references documents(id) on delete cascade,
  -- The page or deck that names it.
  view_id text not null,
  -- box, link, or figure.
  kind text not null,
  -- A box id; a view id, view/box, or view#heading; an embedded view id.
  ref text not null,
  primary key (document_id, target_document_id, view_id, kind, ref)
);
create index document_links_target on document_links (target_document_id);
