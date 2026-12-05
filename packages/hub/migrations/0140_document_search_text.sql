-- The words a document's search vector is made from, kept beside it, so a
-- search shows the passage that matched, from a page's text as much as a
-- box's name. Null until the document is drawn again; a search then shows
-- a passage from its source, as before.
alter table documents add column search_text text;
