-- A space's lanes say which requests wait to be weighed (VAN-3155), and
-- each item's kept facts read them. Three things a lane reads moved with no
-- mark: the lanes a space names, the filers it names, and who manages its
-- owner. Each marks the space now, as a grant on it does.
-- A space's own write takes its row before the rows that hang off it; the
-- org tree is written by a catalog fill alone.
-- locks: workspaces, filers, person_managers

create trigger item_facts_lanes after update of settings on workspaces for each row
  when (old.settings -> 'lanes' is distinct from new.settings -> 'lanes') execute function item_fact_mark('space', 'id');
create trigger item_facts_filers after insert or update or delete on filers for each row execute function item_fact_mark('space', 'workspace_id');

-- A person's manager: every space owned by the person, or by anyone below them, holds a new set of managers.
create function item_fact_mark_managers() returns trigger language plpgsql as $$
declare
  m person_managers;
begin
  if tg_op = 'DELETE' then
    m := old;
  else
    m := new;
  end if;
  insert into item_fact_marks (thing, ref)
    with recursive below (id) as (select m.user_id union select pm.user_id from below join person_managers pm on pm.org_id = m.org_id and pm.manager_id = below.id)
    select 'space', w.id from below join workspaces w on w.org_id = m.org_id and w.owner_user_id = below.id;
  return null;
end;
$$;
create trigger item_facts_managers after insert or delete on person_managers for each row execute function item_fact_mark_managers();
create trigger item_facts_managers_changed after update on person_managers for each row when (old.manager_id is distinct from new.manager_id) execute function item_fact_mark_managers();
