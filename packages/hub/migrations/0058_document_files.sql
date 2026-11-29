-- The files a document's renders name by content address (VAN-3039). A
-- view entry holds vantage-file:<hash> in place of a picture's bytes, and
-- the viewer reads it beside the bundle. The hub answers a hash only for a
-- document a render recorded it under, from the blob it was stored at.
create table document_files (
  document_id text not null references documents(id) on delete cascade,
  hash text not null,
  blob_key text not null,
  content_type text not null,
  primary key (document_id, hash)
);
