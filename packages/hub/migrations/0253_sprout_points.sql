-- What a message points at (VAN-5076): an email, a page, or an item a door
-- outside the hub handed in. The person sees it as a card; Sprout reads it
-- as lines that say how to reach each thing.
alter table sprout_queue add column points jsonb;
