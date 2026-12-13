-- A run no person started says so on its own row (VAN-3167): a job's, a
-- routine's, or a standing delegation's run keeps the kind its caller
-- named (`routine:<install>`, `delegation:<number>`), so Agents lists it
-- apart from the sessions people opened. A run of before takes its kind
-- from the audit log, which kept each call's; one the hub fired itself
-- left no call there, and takes it from the name the hub gave it.
alter table runs add column background text;

update runs r set background = a.run_kind
  from (select distinct on (org_id, run) org_id, run, run_kind from audit where run is not null and run_kind is not null order by org_id, run, at) a
 where a.org_id = r.org_id and a.run = r.id;

update runs set background = 'routine:' || split_part(id, '-', 2)
 where background is null and (id like 'job-%' or id like 'routine-%') and split_part(id, '-', 2) <> '';

analyze runs;
