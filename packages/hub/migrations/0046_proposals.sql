-- An accepted proposal's changes land as ordinary events, each naming the
-- proposal it came from (VAN-3028).
alter table item_events add column proposal text;
create index item_events_proposal on item_events (proposal) where proposal is not null;
