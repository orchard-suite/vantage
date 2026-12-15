-- The open questions on items, which the check that carries orders reads
-- each pass to withdraw its own owner question once it is settled. Few
-- items hold a question, so a partial index keeps that read small.
create index item_rows_asking on item_rows (org_id) where questions <> '[]'::jsonb and discarded is null;
analyze item_rows;
