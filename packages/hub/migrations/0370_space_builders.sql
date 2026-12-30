-- Who finished work in each space, and when they last did (VAN-5102): what
-- "works in it" and "builds in it" mean, worked out once from what is kept
-- of each person's finished items, so a list of people never reads them all.
-- The panel's count of a space's people carries a version (0322), so who
-- leads, who builds, and who the catalog says works here each move its
-- number; a later finish of someone already there moves nothing.
-- locks: workspaces, users, orgs, space_leads, person_roles

create table space_builders (
  org_id text not null references orgs(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  last_at timestamptz not null,
  primary key (workspace_id, user_id)
);
create index space_builders_person on space_builders (user_id);
create index space_builders_org on space_builders (org_id, last_at);

insert into space_builders (org_id, workspace_id, user_id, last_at)
  select d.org_id, i.workspace_id, d.user_id, max(coalesce(d.until, d.at))
    from badge_deeds d join items i on i.id = d.thing join workspaces w on w.id = i.workspace_id
   where d.deed in ('proven', 'shift') and w.kind = 'team' group by 1, 2, 3;
analyze space_builders;

create trigger shared_leads after insert or delete on space_leads for each row execute function shared_bump('crew');
create trigger shared_leads_changed after update on space_leads for each row when ((old.workspace_id, old.user_id) is distinct from (new.workspace_id, new.user_id)) execute function shared_bump('crew');
create trigger shared_builders after insert or delete on space_builders for each row execute function shared_bump('crew');
create trigger shared_builders_changed after update on space_builders for each row when ((old.workspace_id, old.user_id) is distinct from (new.workspace_id, new.user_id)) execute function shared_bump('crew');
create trigger shared_roles after insert or delete on person_roles for each row execute function shared_bump('crew');
create trigger shared_roles_changed after update on person_roles for each row when (old.* is distinct from new.*) execute function shared_bump('crew');
