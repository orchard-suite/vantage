-- One table of editions for every document a space publishes to be used by
-- others: a style decks draw in (VAN-3034) and a page template pages are
-- made from (VAN-3046). The old name stays as a view, which a hub of the
-- release before still reads and writes while this one rolls out.
alter table style_editions rename to document_editions;
create view style_editions as select * from document_editions;
