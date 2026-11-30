-- The topics a scope hands out (VAN-3075): topic name to its grant,
-- { owner: <scope> } or { workspace: <slug> }, with an optional steward.
alter table scopes add column topics jsonb not null default '{}'::jsonb;
