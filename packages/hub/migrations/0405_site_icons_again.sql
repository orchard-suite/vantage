-- An icon kept from the sign-in page of a private site is not that site's
-- (VANW-7790). Every icon kept so far is asked for once more, 50 sites a
-- job, and shows until its job has an answer. The jobs are due once the
-- release that knows a sign-in page has taken over.
update sprout_site_icons set fetched_at = '-infinity' where type is not null;
insert into jobs (id, org_id, kind, payload, run_at, max_attempts)
  select md5(random()::text || g.n), (select min(id) from orgs), 'site-icons', jsonb_build_object('sites', g.sites), now() + interval '10 minutes', 3
    from (select n, jsonb_agg(host) as sites from (select host, (row_number() over (order by host) - 1) / 50 as n from sprout_site_icons where type is not null) s group by n) g
   where exists (select 1 from orgs);
