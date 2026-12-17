-- A finder the hub turned off because people kept leaving its findings, and when it was turned on again (VAN-3195).
create table if not exists finder_switches (
  org_id text not null references orgs(id),
  detector text not null,
  off_at timestamptz,
  reason text,
  on_at timestamptz,
  primary key (org_id, detector)
);
