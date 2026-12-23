-- The database's own time, from pg_stat_statements (VAN-3107). A
-- statement's key, as the hub and the database can both write it, beside
-- its text, so a stack's statement meets the database's counters for it.
alter table load_statements add column own text;

-- What the counters held at the last read, by the database's own id for a
-- statement, so each read notes only what was added since.
create table load_db_seen (
  queryid bigint primary key,
  calls double precision not null,
  ms double precision not null
);

-- The counters, where the database has them loaded and the hub may make
-- them; a database without them, or a role that may not, goes on without.
do $$
begin
  create extension if not exists pg_stat_statements;
exception when others then
  null;
end $$;
