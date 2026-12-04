-- A person's restricted area is a part of their own space (VAN-2025): a
-- kind of workspace of its own, never a team space and under no scope.
alter table workspaces drop constraint workspaces_kind_check;
alter table workspaces add constraint workspaces_kind_check check (kind in ('personal', 'team', 'area'));
update workspaces set kind = 'area', scope = null, program = null where area_of is not null;
alter table workspaces add constraint workspaces_area_tie check ((kind = 'area') = (area_of is not null));
alter table workspaces add constraint workspaces_area_unplaced check (kind <> 'area' or (scope is null and program is null and level = 'restricted'));
