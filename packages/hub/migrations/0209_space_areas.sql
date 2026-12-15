-- Any space may have areas (VAN-2033): a workspace of kind area that
-- belongs to one space, named for what it protects (Legal, Security, or a
-- name from the estate's own list). A person's own
-- area is the one named Restricted, owned by its person; a space's area
-- has no owner, clears people by its grants, and has a steward who alone
-- moves things out.
alter table workspaces add column area_name text;
alter table workspaces add column steward_user_id text references users(id);
update workspaces set area_name = 'Restricted' where kind = 'area';

alter table workspaces drop constraint workspaces_area_unplaced;
alter table workspaces add constraint workspaces_area_unplaced check (kind <> 'area' or (scope is null and program is null and level = 'restricted'));
alter table workspaces add constraint workspaces_area_named check ((kind = 'area') = (area_name is not null));
alter table workspaces add constraint workspaces_area_personal check (kind <> 'area' or ((area_name = 'Restricted') = (owner_user_id is not null)));

drop index workspaces_one_area;
create unique index workspaces_area_name on workspaces (area_of, lower(area_name)) where area_of is not null and disabled_at is null;
