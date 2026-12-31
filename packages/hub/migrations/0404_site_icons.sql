-- Every link shows where it goes (VANW-7790). The links saved before the hub
-- kept an icon for each linked site are read once: one job for each
-- organization, due once the release that knows it has taken over.
insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
  select md5(random()::text || id), id, 'site-icons', '{"saved": {}}', now() + interval '10 minutes', 3, 'site-icons:saved' || id from orgs
  on conflict do nothing;
