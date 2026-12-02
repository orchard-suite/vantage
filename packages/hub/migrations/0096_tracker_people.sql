-- A person a tracker names is a person in the hub (VAN-3090): one nobody
-- holds is a pending person, known by their tracker account
-- (tracker:<site host>/<account id>) and their email when it is given.
alter table person_addresses drop constraint person_addresses_source_check;
alter table person_addresses add constraint person_addresses_source_check check (source in ('sign-in', 'scope-tree', 'admin', 'tracker'));
