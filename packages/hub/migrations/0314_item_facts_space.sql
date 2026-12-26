-- Each item's kept facts keep the space it sits in (VAN-3123 point 1), so a
-- list narrowed to a space reads where its items stand as one small set by
-- this index, in a space of ten thousand items as in a space of ten. The
-- facts model builds again at its next version and fills the column; a
-- space that moves leaves a mark (0301), so the pass keeps it.
-- locks: item_facts
alter table item_facts add column if not exists workspace_id text;
create index if not exists item_facts_space_ready on item_facts (workspace_id, ready);
analyze item_facts;
