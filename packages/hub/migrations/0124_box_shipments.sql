-- Code shipped under a box (VAN-0007): a release carried a commit that
-- touched files a box's evidence ties name. Kept at ingest, one row per
-- box and commit, with the items the commit names, so an item's own
-- commits never shake it. The stale rule reads these against each approved
-- item's pinned boxes; a verdict that it still holds names the releases
-- it judged in its footing.
create table box_shipments (
  org_id text not null references orgs(id) on delete cascade,
  thing_id text not null,
  repository text not null,
  sha text not null,
  tag text not null,
  at timestamptz not null,
  items text[] not null default '{}',
  primary key (org_id, thing_id, repository, sha)
);
create index box_shipments_thing on box_shipments (thing_id, at);
