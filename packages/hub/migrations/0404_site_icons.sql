-- Every link shows where it goes (VANW-7790). The links saved before the hub
-- kept an icon for each linked site are read once: one job for each
-- organization that has saved anything, due once the release that knows it has taken over.
insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
  select md5(random()::text || o.id), o.id, 'site-icons', '{"saved": {}}', now() + interval '10 minutes', 3, 'site-icons:saved' || o.id from orgs o
   where exists (select 1 from documents where org_id = o.id) or exists (select 1 from item_rows where org_id = o.id)
      or exists (select 1 from decisions where org_id = o.id) or exists (select 1 from journal_days where org_id = o.id)
  on conflict do nothing;
