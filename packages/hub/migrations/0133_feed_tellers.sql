-- Where each teller of the item feed has read to (VAN-3120): a worker tells
-- the hub's processes what the feed added, so no item write sends a notice.
create table feed_tellers (
  name text primary key,
  position bigint not null
);
