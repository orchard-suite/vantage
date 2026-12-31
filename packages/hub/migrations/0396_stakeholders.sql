-- A stakeholder (VAN-3155 point 13) is a second standing on the filers
-- roster: they file as a filer does, and read the space's open requests
-- and its roadmap in the public view. No grant holds one. Who a space
-- names now decides what they reach, so a change to the roster moves the
-- organization's `reach` number, as a change of manager does.
-- locks: filers, invites
alter table filers add column role text not null default 'filer' check (role in ('filer', 'stakeholder'));

alter table invites drop constraint invites_role_check;
alter table invites add constraint invites_role_check check (role in ('filer', 'stakeholder', 'viewer', 'author'));

create trigger shared_filers after insert or delete on filers for each row execute function shared_bump('reach');
create trigger shared_filers_changed after update on filers for each row when (old.* is distinct from new.*) execute function shared_bump('reach');

analyze filers;
