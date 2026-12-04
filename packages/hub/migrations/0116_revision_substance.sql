-- Each revision of a record keeps the substance the record had once it
-- was written (VAN-3111), so the text an approved item pinned can be found
-- again and shown beside the text it has now. A revision kept before this
-- has none; its pinned text is not known.
alter table decision_revisions add column substance text;
