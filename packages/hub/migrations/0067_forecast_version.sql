-- A stored forecast names the hub release that made it: a read on another
-- release computes it again, so a release that changes how forecasts are
-- made never serves the old code's answer. One stored before this column
-- has none, and is computed again on its first read.
alter table forecasts add column version text;
