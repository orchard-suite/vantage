-- A program's facts read a whole tree's items for the few done on a
-- person's word, and the floor reads the items its runs claim; most items
-- are neither, so each set has an index of its own and the rest is never
-- read for them.
create index item_rows_on_word on item_rows (org_id, state_since) where class = 'done' and grade in ('attested', 'approved') and discarded is null;
create index item_rows_claim_run on item_rows (claim_run) where claim_run is not null and discarded is null;
