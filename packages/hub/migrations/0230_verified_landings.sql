-- A verified landing proves every commit it landed (VAN-3070). When the git
-- connector finds a pipeline that passed release-damnit verify for a
-- landing, each commit that landing brought to its branch (the commit,
-- and every commit its history holds that its first parent's does not)
-- is kept here, so the check passes every item those commits name.
create table verified_landings (
  org_id text not null references orgs(id),
  -- host/owner/name, as the connector names it.
  repository text not null,
  -- A commit the landing brought, in full.
  sha text not null,
  -- The landing's own commit, in full.
  landing text not null,
  -- The forge's id of the pipeline that verified it.
  pipeline text not null,
  -- When that pipeline finished.
  at timestamptz not null,
  primary key (org_id, repository, sha)
);
