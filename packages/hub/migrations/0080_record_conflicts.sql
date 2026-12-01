-- A conflict may name any two or more records, not only two standard lines
-- (VAN-3072). A records conflict keeps the clashing passages, the evidence,
-- an agent's pick with how sure it is, and the case against; its pick is
-- the settlement its rulers accept. `pair` is its records' ids, sorted and
-- joined, so a pair ruled not a conflict is never raised again.
alter table standard_conflicts add column kind text not null default 'lines' check (kind in ('lines', 'records'));
alter table standard_conflicts add column passages jsonb;
alter table standard_conflicts add column evidence text;
alter table standard_conflicts add column pick jsonb;
alter table standard_conflicts add column against text;
alter table standard_conflicts add column pair text;
alter table standard_conflicts drop constraint standard_conflicts_state_check;
alter table standard_conflicts add constraint standard_conflicts_state_check check (state in ('open', 'ruled', 'settled', 'dismissed'));
create index standard_conflicts_pair on standard_conflicts (org_id, pair) where kind = 'records';
-- The names a record retires, each with what replaces it (VAN-3072): the
-- stale-reference detector finds them in older records that still use them.
alter table decisions add column retires jsonb not null default '[]';
