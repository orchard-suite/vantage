-- The release whose kinds the hub's saved kinds follow: the one that began
-- to start last. While a new release rolls out, a process of the one before
-- it reads this and leaves the kinds as the new one laid them (VAN-3179).
create table kind_layer (
  one boolean primary key default true check (one),
  version text not null,
  started timestamptz not null
);
