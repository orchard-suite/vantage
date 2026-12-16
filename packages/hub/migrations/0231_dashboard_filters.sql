-- A dashboard's time range and its choices (VAN-5072): what every panel on it is read over.
alter table dashboards add column filters jsonb not null default '{}'::jsonb;
