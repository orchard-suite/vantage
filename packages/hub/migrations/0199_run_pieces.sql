-- A piece of a session is a run, or a stretch of one (VAN-3167). A run the
-- hub named for a connection was one session's, so it is a piece whole. A
-- run named for an agent or a person held the calls of many sessions that
-- named none, so each stretch of it, by position, is a piece of the
-- session that made those events. An event's run is its session's from
-- then on: the event keys file it there, and every read follows them.
alter table run_parts add column first bigint not null default 0;
alter table run_parts add column last bigint not null default 9223372036854775807;
alter table run_parts add column by_user text;
alter table run_parts drop constraint run_parts_pkey;
alter table run_parts add primary key (org_id, part, first);
