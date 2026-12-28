-- What the catalog says of an agent of the company sign-in, whose token
-- names its application by id alone: the name it gave the agent (so a
-- newer one there is followed, and a name a person gave is not touched),
-- what the application is, whether its template runs as a job, and when the
-- catalog was last asked, so one it does not know is not asked for all day.
alter table agents
  add column catalog_name text,
  add column about text,
  add column template_job boolean,
  add column catalog_asked_at timestamptz;
analyze agents;
