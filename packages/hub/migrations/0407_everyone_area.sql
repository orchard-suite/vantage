-- A space's Everyone area (VAN-2033 point 11): the one area that is wider
-- than its space. It protects nothing, so it sits at the general level: every
-- signed-in person of the organization reads it, and the space's owner and
-- authors write it. Every other area stays restricted.
--
-- Who opens it is kept as grants, so the one check on a space, and every
-- query that reads grants, decides it with no case of its own. The grants
-- follow the space's in the same statement that changes them: nobody sets
-- them by hand, and none can be left behind.
-- locks: workspaces, grants
alter table workspaces drop constraint workspaces_area_unplaced;
alter table workspaces add constraint workspaces_area_unplaced check (
  kind <> 'area' or (scope is null and program is null and (
    level = 'restricted'
    or (area_name = 'Everyone' and level = 'general' and owner_user_id is null and steward_user_id is null)
  ))
);

-- The grants a space's Everyone area holds: the organization reads it, the
-- space's authors write it, and its owner writes it and may start builders.
create function everyone_area_grants(space text) returns table (role text, subject_kind text, subject_id text, starts boolean) language sql stable as $$
  select case when bool_or(h.author) then 'author' else 'viewer' end, h.kind, h.id, bool_or(h.starts)
    from (
      select false as author, 'org' as kind, w.org_id as id, false as starts from workspaces w where w.id = space
      union all
      select true, 'user', w.owner_user_id, true from workspaces w where w.id = space and w.owner_user_id is not null
      union all
      select true, g.subject_kind, g.subject_id, g.starts from grants g where g.workspace_id = space and g.role = 'author'
    ) h
   group by h.kind, h.id
$$;

-- Brings the grants of a space's Everyone area in line with the space's; a
-- space with none in service has nothing to bring.
create function everyone_area_sync(space text) returns void language plpgsql as $$
declare
  area text;
  org text;
begin
  select w.id, w.org_id into area, org from workspaces w where w.area_of = space and w.level = 'general' and w.disabled_at is null;
  if area is null then return; end if;
  delete from grants g where g.workspace_id = area
     and not exists (select 1 from everyone_area_grants(space) x where x.subject_kind = g.subject_kind and x.subject_id = g.subject_id);
  insert into grants (id, org_id, workspace_id, role, subject_kind, subject_id, starts, origin, via)
    select gen_random_uuid()::text, org, area, x.role, x.subject_kind, x.subject_id, x.starts, 'tree', 'its space' from everyone_area_grants(space) x
    on conflict (workspace_id, subject_kind, subject_id) do update set role = excluded.role, starts = excluded.starts, origin = excluded.origin, via = excluded.via
      where (grants.role, grants.starts, grants.origin, grants.via) is distinct from (excluded.role, excluded.starts, excluded.origin, excluded.via);
end;
$$;

create function everyone_area_of_grant() returns trigger language plpgsql as $$
begin
  if tg_op <> 'INSERT' then perform everyone_area_sync(old.workspace_id); end if;
  if tg_op <> 'DELETE' and (tg_op = 'INSERT' or new.workspace_id <> old.workspace_id) then perform everyone_area_sync(new.workspace_id); end if;
  return null;
end;
$$;
create trigger everyone_area_grants after insert or update or delete on grants for each row execute function everyone_area_of_grant();

create function everyone_area_of_space() returns trigger language plpgsql as $$
begin
  perform everyone_area_sync(coalesce(new.area_of, new.id));
  return null;
end;
$$;
create trigger everyone_area_opened after insert on workspaces for each row when (new.area_of is not null and new.level = 'general') execute function everyone_area_of_space();
create trigger everyone_area_changed after update of owner_user_id, disabled_at on workspaces for each row
  when (old.owner_user_id is distinct from new.owner_user_id or old.disabled_at is distinct from new.disabled_at) execute function everyone_area_of_space();
