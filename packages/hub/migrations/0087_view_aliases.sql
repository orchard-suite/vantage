-- Where a view went when its document was split: a split moves some views
-- into another document, and an old link that names one of them by
-- `?view=` is sent to the document that holds it now. Keyed by document id,
-- so it outlives a later move or rename of either document. A view saved
-- again in the source takes it back: an alias only answers where the
-- source no longer has the view.
create table view_aliases (
  document_id text not null references documents(id) on delete cascade,
  view_id text not null,
  to_document_id text not null references documents(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (document_id, view_id)
);
