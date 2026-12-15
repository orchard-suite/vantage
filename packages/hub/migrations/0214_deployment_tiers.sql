-- A delivery path names a tier, never a spelling (VAN-3171). Each deployment
-- keeps the tier its source's binding mapped its environment to; one with
-- no tier answers as its environment's own name, which matches a path only
-- when that name is a tier the organization holds.
alter table deployments add column tier text;
create index deployments_by_tier on deployments (org_id, (coalesce(tier, environment)), repository, at);
analyze deployments;
