-- What people hold changes in the Toolshed, by a press here or by a move in
-- the directory (VAN-5048). How many times it did, so every process of the
-- hub knows its own read is old, and the last move an admin was told of.
-- locks: orgs

create table toolshed_reads (
  org_id text primary key references orgs(id) on delete cascade,
  turn integer not null default 0,
  moves bigint not null default 0
);
