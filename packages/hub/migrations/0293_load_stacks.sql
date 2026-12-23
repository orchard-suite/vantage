-- The load ledger down to the statement, and by the day (VAN-3107).
-- A stack row in `load_hours` names a statement by an id; its text is kept
-- here once, and `seen` is the last day a process stored it, so a text no
-- stack names any more can go.
create table load_statements (
  id text primary key,
  sql text not null,
  seen date not null default current_date
);

-- The same ledger added up by the day, in UTC, written beside each hour:
-- what a check's normal and trend are read from, so no read adds up weeks
-- of hours. It leaves out the stacks and each caller's routes.
create table load_days (
  day date not null,
  kind text not null,
  name text not null,
  calls bigint not null default 0,
  ms double precision not null default 0,
  rows bigint not null default 0,
  bytes bigint not null default 0,
  errors bigint not null default 0,
  extra bigint not null default 0,
  peak double precision not null default 0,
  buckets bigint[] not null default '{}',
  primary key (day, kind, name)
);

-- The days the hours already hold, so a check has its normal from the start.
with sums as (
  select (hour at time zone 'UTC')::date as day, kind, name, sum(calls) as calls, sum(ms) as ms, sum(rows) as rows, sum(bytes) as bytes, sum(errors) as errors, sum(extra) as extra, max(peak) as peak
  from load_hours where hour >= now() - interval '35 days' and kind <> 'caller-route' group by 1, 2, 3
), bucket as (
  select (hour at time zone 'UTC')::date as day, kind, name, i, sum(v)::bigint as v
  from load_hours, unnest(buckets) with ordinality as x(v, i)
  where hour >= now() - interval '35 days' and kind <> 'caller-route' group by 1, 2, 3, 4
), arrays as (
  select day, kind, name, array_agg(v order by i) as b from bucket group by 1, 2, 3
)
insert into load_days (day, kind, name, calls, ms, rows, bytes, errors, extra, peak, buckets)
select s.day, s.kind, s.name, s.calls, s.ms, s.rows, s.bytes, s.errors, s.extra, s.peak, coalesce(a.b, '{}')
from sums s left join arrays a on a.day = s.day and a.kind = s.kind and a.name = s.name;

analyze load_days;
