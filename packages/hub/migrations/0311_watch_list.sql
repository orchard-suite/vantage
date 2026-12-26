-- The watch list (VAN-3131): a number the hub reads each day beside its
-- friction points, from its own load ledger or from a connector's fact,
-- kept by day so shipped work is watched after its item closes. A watch
-- ends on its own day, and a point with none is kept for good.
-- locks: orgs, friction_points
alter table friction_points add column watch_until date;

create table watch_days (
  org_id text not null references orgs (id),
  slug text not null,
  day date not null,
  n double precision not null,
  of double precision,
  at timestamptz not null default now(),
  primary key (org_id, slug, day),
  foreign key (org_id, slug) references friction_points (org_id, slug) on delete cascade
);
