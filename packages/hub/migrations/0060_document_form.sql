-- What a document holds (VAN-3041): diagram, pages, deck, roadmap, or
-- style, read from its head's views by every save. A workspace shows its
-- documents by form. A document saved before this column existed has none
-- until a reader's list reads it from its head and keeps it.
alter table documents add column form text;
