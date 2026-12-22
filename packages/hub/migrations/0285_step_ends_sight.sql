-- How a found step was seen (VAN-3188): `via` is the sight that saw it done
-- (this hub's own text, the catalog, a connector, or the side that asked,
-- which tried what the step was for), and `woke` is what woke the look (a
-- report that a thing changed, a save here, the clock's net, an opened
-- card, a person's press, a connector's own run). Both are empty on a step
-- that ended any other way. The steps model fills them when it is built
-- again.
alter table step_ends add column via text, add column woke text;
