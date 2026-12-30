-- What a chat's answer rests on, said plainly (VANW-7618).
-- What the last piece of an agent's words left open for the next: a mark
-- that has begun and not ended is no word yet (fact-marks.ts). Read with its row
-- by key alone, so it needs no statistics.
-- locks: sprout_hosted
alter table sprout_hosted add column marks jsonb;

-- The icon of each site a chat read a page of, fetched once by the hub, so
-- no reader's browser ever tells a site it was read (site-icons.ts). A site
-- with none is kept too, and asked again later.
create table sprout_site_icons (
  host text primary key,
  type text,
  bytes bytea,
  fetched_at timestamptz not null default now(),
  check ((type is null) = (bytes is null))
);
