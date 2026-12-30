-- A mirror draws its tracker's dashboards, and the filters behind their
-- tiles, in its own space (VAN-3175 point 7). `origin` is where one came
-- from in the tracker, such as jira:dashboard:20, so the next run finds
-- the one it made; a person's own has none.
-- locks: dashboards, saved_queries
alter table dashboards add column origin text;
alter table saved_queries add column origin text;
create unique index dashboards_origin on dashboards (workspace_id, origin) where origin is not null;
create unique index saved_queries_origin on saved_queries (workspace_id, origin) where origin is not null;
analyze dashboards;
analyze saved_queries;
