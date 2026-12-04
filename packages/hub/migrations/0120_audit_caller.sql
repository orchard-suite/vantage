-- Every audit row names who made the call beside the person: the agent
-- acting for them, the run the call belongs to, and a background run's
-- kind and ref (VAN-2009). All three are absent for a person's own act.
alter table audit add column agent text;
alter table audit add column run text;
alter table audit add column run_kind text;
create index audit_run on audit (org_id, run, at desc) where run is not null;
