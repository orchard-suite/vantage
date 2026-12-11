-- How far each organization's order check has read the item events
-- (VAN-5049 point 10).
create table order_cursors (
  org_id text primary key references orgs(id),
  position bigint not null
);
