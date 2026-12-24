-- A list narrowed to where items stand (ready, blocked, moving) reads the
-- items that stand there from the kept facts by this index, as one set,
-- never by asking each item of the organization in turn.
create index item_facts_ready on item_facts (org_id, ready);
