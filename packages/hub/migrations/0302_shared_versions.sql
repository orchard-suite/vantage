-- The facts every request shares (VAN-3123 point 4): the kinds, the scope
-- tree, the spaces, the teams, the people, and who may open what. Each
-- process holds them, each set under the number here, and a request reads
-- its organization's numbers in one statement before it uses one it holds.
-- A trigger moves a set's number in the writer's own transaction, so no
-- write can change a set and leave its number, and a write that changes
-- nothing moves none.
-- Every table this step locks is taken first, in the order the hub's own
-- writes take them: a sign-in writes the person, then their addresses and
-- teams; a scope tree's read writes the scopes and their moves, then the
-- spaces they place; a space's write takes the space, then its grants; a document's
-- save, its kinds.
-- locks: users, person_addresses, teams, team_members, scopes, governance_events, scope_moves, workspaces, workspace_mirrors, grants, item_kinds

create table shared_versions (
  org_id text not null,
  set text not null,
  n bigint not null,
  primary key (org_id, set)
);

create function shared_bump() returns trigger language plpgsql as $$
declare
  was text;
  now_in text;
begin
  if tg_op <> 'INSERT' then
    was := old.org_id;
  end if;
  if tg_op <> 'DELETE' then
    now_in := new.org_id;
  end if;
  insert into shared_versions (org_id, set, n)
    select o, tg_argv[0], 1 from (select distinct o from unnest(array[was, now_in]) o where o is not null) x
    on conflict (org_id, set) do update set n = shared_versions.n + 1;
  return null;
end;
$$;

-- A person's own marks that change by the minute (where their day stands, their theme, what they are told) are no shared fact.
create trigger shared_people_rows after insert or delete on users for each row execute function shared_bump('people');
create trigger shared_people_changed after update on users for each row
  when ((to_jsonb(old) - array['day_reached', 'day_looked', 'day_since', 'theme', 'notify', 'notify_kinds', 'runtime_grant']) is distinct from (to_jsonb(new) - array['day_reached', 'day_looked', 'day_since', 'theme', 'notify', 'notify_kinds', 'runtime_grant']))
  execute function shared_bump('people');
create trigger shared_addresses after insert or delete on person_addresses for each row execute function shared_bump('people');
create trigger shared_addresses_changed after update on person_addresses for each row when (old.* is distinct from new.*) execute function shared_bump('people');
create trigger shared_teams after insert or delete on teams for each row execute function shared_bump('teams');
create trigger shared_teams_changed after update on teams for each row when (old.* is distinct from new.*) execute function shared_bump('teams');
create trigger shared_members after insert or delete on team_members for each row execute function shared_bump('teams');
create trigger shared_members_changed after update on team_members for each row when (old.* is distinct from new.*) execute function shared_bump('teams');
create trigger shared_scopes after insert or delete on scopes for each row execute function shared_bump('scopes');
create trigger shared_scopes_changed after update on scopes for each row when (old.* is distinct from new.*) execute function shared_bump('scopes');
create trigger shared_moves after insert or delete on governance_events for each row execute function shared_bump('scopes');
create trigger shared_moves_changed after update on governance_events for each row when (old.* is distinct from new.*) execute function shared_bump('scopes');
create trigger shared_scope_moves after insert or delete on scope_moves for each row execute function shared_bump('scopes');
create trigger shared_scope_moves_changed after update on scope_moves for each row when (old.* is distinct from new.*) execute function shared_bump('scopes');
create trigger shared_spaces after insert or delete on workspaces for each row execute function shared_bump('spaces');
create trigger shared_spaces_changed after update on workspaces for each row when (old.* is distinct from new.*) execute function shared_bump('spaces');
-- A mirror's own runs write its row often; only what it mirrors and whether it is live are facts of its space.
create trigger shared_mirrors after insert or delete on workspace_mirrors for each row execute function shared_bump('spaces');
create trigger shared_mirrors_changed after update on workspace_mirrors for each row when ((old.live, old.tracker, old.site, old.project) is distinct from (new.live, new.tracker, new.site, new.project)) execute function shared_bump('spaces');
create trigger shared_grants after insert or delete on grants for each row execute function shared_bump('access');
create trigger shared_grants_changed after update on grants for each row when (old.* is distinct from new.*) execute function shared_bump('access');
create trigger shared_kinds after insert or delete on item_kinds for each row execute function shared_bump('kinds');
create trigger shared_kinds_changed after update on item_kinds for each row when (old.* is distinct from new.*) execute function shared_bump('kinds');
