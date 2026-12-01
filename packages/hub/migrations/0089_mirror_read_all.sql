-- A copy whose push failed for good owes a full read (VAN-3078): while
-- this is set, the hub asks its connector to read every ticket again, and
-- the copy finishes only on a run that did.
alter table workspace_mirrors add column read_all boolean not null default false;
