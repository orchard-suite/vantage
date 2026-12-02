-- The newest run a runtime reported on an item (VAN-3065): its runtime,
-- agent, stage, round, newest step, and how it ended, folded from the
-- item's run events like every other column of the item.
alter table items add column live jsonb;
