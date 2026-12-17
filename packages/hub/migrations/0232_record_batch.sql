-- Records drafted together, such as one per program from one template, name
-- the batch they were drafted in. The Inbox shows a batch that waits on one
-- person as one card, and each record in it is still ruled as itself.
alter table decisions add column batch text;
create index decisions_batch on decisions (registry_id, batch) where batch is not null;

-- The Inbox reads records by their batch.
analyze decisions;
