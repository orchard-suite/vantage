-- A mirror masks what earlier runs copied (VANW-909): the version of the
-- secret guard's rules its stored text last passed. A mirror below the
-- current version is swept on its next run.
alter table workspace_mirrors add column masked_rules integer not null default 0;
