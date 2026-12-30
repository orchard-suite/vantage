-- A person's own space is private by its kind and is never restricted
-- (VAN-2022): that level stops every export, and it belongs to the
-- restricted area inside the space. One that was marked so goes back to
-- the level a space has when it states none.
-- locks: workspaces
update workspaces set level = null where kind = 'personal' and level = 'restricted';
alter table workspaces add constraint workspaces_own_never_restricted check (kind <> 'personal' or level is distinct from 'restricted');
analyze workspaces;
