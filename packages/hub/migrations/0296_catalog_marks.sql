-- The catalog push sends only what changed (VAN-3021, VAN-3123 point 3).
-- A change marks the parts of the push it moves, in the same transaction
-- as the change: a part whole, or one item or one run by its id. A push
-- builds again only what is marked, compares it with what it last sent,
-- and sends only what moved. Marks are only ever added, never updated, so
-- writers at once never wait on each other's mark; a push deletes exactly
-- the marks it read.
-- Every table this step locks is taken first, in the order the hub's own
-- writes take them: a mirror's run writes its mirror and then its items, a
-- read through the view locks the view and then item_rows, and an item's
-- write takes its row, then its events and links. A step that took them
-- as it went would hold one a writer waits on while it waits on one that
-- writer holds. The migration runner takes them, from the line below,
-- before the step runs.
-- locks: workspace_mirrors, items, item_rows, item_events, item_links, item_kinds, runs, run_spend, documents, decisions, decision_registries, standard_editions, standard_exceptions, standard_conflicts, glossary_terms, standing_delegations, time_labor, agents, routines, job_installs, publications, sources, grants, teams, team_members, listeners, tokens, saved_queries, guest_links, bundles, status_editions, scopes, users, workspaces, orgs, catalog_pushed

create table catalog_marks (
  id bigint generated always as identity primary key,
  org_id text not null references orgs(id) on delete cascade,
  section text not null,
  ref text not null default ''
);
create index catalog_marks_org on catalog_marks (org_id, id);

-- What the catalog holds of each organization, as the hub last sent it:
-- each entity with the part it was built in, the thing it was built from,
-- its space and fault for the counts a space carries, and its digest.
create table catalog_entities (
  org_id text not null references orgs(id) on delete cascade,
  blueprint text not null,
  key text not null,
  section text not null,
  ref text not null default '',
  workspace_id text,
  fault text,
  digest text not null,
  entity jsonb not null,
  primary key (org_id, blueprint, key)
);
create index catalog_entities_part on catalog_entities (org_id, section, ref);

-- The push no longer keeps a hash of everything: it keeps what it last
-- offered of the kinds and actions, and counts from the cache.
alter table catalog_pushed rename column hash to offered;
alter table catalog_pushed alter column offered set default '';
alter table catalog_pushed alter column entities set default 0;
alter table catalog_pushed alter column approvals set default 0;

-- Marks parts of one organization's push and queues the push: a few
-- seconds out so a burst of writes pushes once, and at least half a minute
-- after the last push so a hub that never stops writing pushes twice a
-- minute at most. The queue's key keeps two pushes of one organization
-- from running at once.
create function catalog_mark(org text, sections text[], refs text[]) returns void language plpgsql as $$
begin
  if org is null or not exists (select 1 from catalog_push) then
    return;
  end if;
  insert into catalog_marks (org_id, section, ref) select org, s, r from unnest(sections) s, unnest(refs) r;
  insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
    values (md5(random()::text || clock_timestamp()::text), org, 'catalog', '{}'::jsonb,
            greatest(now() + interval '5 seconds', (select p.pushed_at + interval '30 seconds' from catalog_pushed p where p.org_id = org)), 3, 'catalog:' || org)
    on conflict (dedupe_key) where state = 'queued' do nothing;
end;
$$;

-- A table whose change moves whole parts: the parts are the trigger's first
-- argument, comma separated. An update that changed none of the columns
-- named in its second argument, or nothing at all when it names none,
-- marks nothing.
create or replace function catalog_push_queue() returns trigger language plpgsql as $$
declare
  org text;
  cols text[];
begin
  if not exists (select 1 from catalog_push) then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if tg_nargs > 1 then
      cols := string_to_array(tg_argv[1], ',');
      if (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(to_jsonb(old)) e where e.key = any(cols))
         = (select coalesce(jsonb_object_agg(e.key, e.value), '{}') from jsonb_each(to_jsonb(new)) e where e.key = any(cols)) then
        return null;
      end if;
    elsif to_jsonb(old) = to_jsonb(new) then
      return null;
    end if;
  end if;
  if tg_op = 'DELETE' then
    org := old.org_id;
  else
    org := new.org_id;
  end if;
  perform catalog_mark(org, string_to_array(tg_argv[0], ','), array['']);
  return null;
end;
$$;

-- An item: itself by its id, and the parts its counts reach. A move of its
-- place (its parent, key, space, kind, or discarding) reaches every item
-- under it, whose epic it may be, and every item that names it as toward.
create function catalog_mark_items() returns trigger language plpgsql as $$
declare
  o item_rows;
  n item_rows;
  whole boolean := true;
  moved boolean := false;
  reach text[];
begin
  if not exists (select 1 from catalog_push) then
    return null;
  end if;
  if tg_op = 'DELETE' then
    o := old;
    n := old;
  elsif tg_op = 'INSERT' then
    o := new;
    n := new;
  else
    o := old;
    n := new;
    if (o.key, o.title, o.state, o.class, o.labels, o.holders, o.parent_id, o.owner_kind, o.owner_id, o.scope, o.delegated_agent, o.kind_id, o.events, o.workspace_id, o.plan_id, o.discarded, o.state_since, o.asker_id, o.claim_user, o.claim_agent, o.claim_run, o.ticks)
       is not distinct from (n.key, n.title, n.state, n.class, n.labels, n.holders, n.parent_id, n.owner_kind, n.owner_id, n.scope, n.delegated_agent, n.kind_id, n.events, n.workspace_id, n.plan_id, n.discarded, n.state_since, n.asker_id, n.claim_user, n.claim_agent, n.claim_run, n.ticks) then
      return null;
    end if;
    whole := (o.key, o.title, o.state, o.class, o.labels, o.parent_id, o.owner_kind, o.owner_id, o.scope, o.kind_id, o.workspace_id, o.discarded, o.state_since, o.asker_id)
             is distinct from (n.key, n.title, n.state, n.class, n.labels, n.parent_id, n.owner_kind, n.owner_id, n.scope, n.kind_id, n.workspace_id, n.discarded, n.state_since, n.asker_id);
    moved := (o.parent_id, o.key, o.workspace_id, o.kind_id, o.discarded) is distinct from (n.parent_id, n.key, n.workspace_id, n.kind_id, n.discarded);
  end if;
  reach := array[n.id];
  if moved then
    reach := reach || array(
      with recursive under(id) as (select r.id from item_rows r where r.parent_id = n.id union select r.id from item_rows r join under u on r.parent_id = u.id)
      select id from under
      union select l.item_id from item_links l where l.rel = 'toward' and l.target = n.id);
  end if;
  perform catalog_mark(n.org_id, array['items'], reach);
  if whole then
    perform catalog_mark(n.org_id, array['goals', 'people', 'approvals'], array['']);
  end if;
  -- A routine says whether the item it answers is open, so a new, gone, or moved item reaches the runners.
  if tg_op <> 'UPDATE' or moved then
    perform catalog_mark(n.org_id, array['runners'], array['']);
  end if;
  return null;
end;
$$;

-- A link: the item it is on, and the goals when it points toward one.
create function catalog_mark_item_links() returns trigger language plpgsql as $$
declare
  l item_links;
  org text;
begin
  if not exists (select 1 from catalog_push) then
    return null;
  end if;
  if tg_op = 'DELETE' then
    l := old;
  else
    l := new;
  end if;
  select r.org_id into org from item_rows r where r.id = l.item_id;
  perform catalog_mark(org, array['items'], array[l.item_id]);
  if l.rel = 'toward' then
    perform catalog_mark(org, array['goals'], array['']);
  end if;
  return null;
end;
$$;

-- A document: the parts that name it, and the items whose boxes it holds.
create function catalog_mark_documents() returns trigger language plpgsql as $$
declare
  d documents;
begin
  if not exists (select 1 from catalog_push) then
    return null;
  end if;
  if tg_op = 'DELETE' then
    d := old;
  else
    d := new;
  end if;
  if tg_op = 'UPDATE' and (old.name, old.slug, old.workspace_id) is not distinct from (new.name, new.slug, new.workspace_id) then
    return null;
  end if;
  perform catalog_mark(d.org_id, array['documents', 'terms', 'kinds', 'runners', 'around'], array['']);
  perform catalog_mark(d.org_id, array['items'], array(
    select distinct l.item_id from item_links l
     where l.rel in ('box', 'view', 'adds', 'changes', 'retires') and (l.target = d.id or (l.target >= d.id || '#' and l.target < d.id || '$'))));
  return null;
end;
$$;

-- A record: the records and standards, and the items that cite it.
create function catalog_mark_decisions() returns trigger language plpgsql as $$
declare
  x decisions;
begin
  if not exists (select 1 from catalog_push) then
    return null;
  end if;
  -- What only search and the citation index keep moves nothing the catalog holds.
  if tg_op = 'UPDATE' and to_jsonb(old) - array['search', 'cites_indexed', 'words', 'words_of'] = to_jsonb(new) - array['search', 'cites_indexed', 'words', 'words_of'] then
    return null;
  end if;
  if tg_op = 'DELETE' then
    x := old;
  else
    x := new;
  end if;
  perform catalog_mark(x.org_id, array['records', 'standards'], array['']);
  perform catalog_mark(x.org_id, array['items'], array(select distinct l.item_id from item_links l where l.rel = 'decision' and l.target = x.id));
  return null;
end;
$$;

-- A run, by its id: the run itself, what it spent, and each item it worked.
create function catalog_mark_runs() returns trigger language plpgsql as $$
declare
  org text;
  run text;
begin
  if not exists (select 1 from catalog_push) then
    return null;
  end if;
  if tg_table_name = 'runs' then
    if tg_op = 'UPDATE' and (old.ended, old.handout, old.seat, old.agent_id, old.user_id, old.events) is not distinct from (new.ended, new.handout, new.seat, new.agent_id, new.user_id, new.events) then
      return null;
    end if;
    if tg_op = 'DELETE' then
      org := old.org_id;
      run := old.id;
    else
      org := new.org_id;
      run := new.id;
    end if;
  else
    org := new.org_id;
    run := new.run;
  end if;
  if run is not null then
    perform catalog_mark(org, array['runs'], array[run]);
  end if;
  return null;
end;
$$;

drop trigger catalog_push_workspaces on workspaces;
drop trigger catalog_push_documents on documents;
drop trigger catalog_push_registries on decision_registries;
drop trigger catalog_push_decisions on decisions;
drop trigger catalog_push_editions on standard_editions;
drop trigger catalog_push_exceptions on standard_exceptions;
drop trigger catalog_push_conflicts on standard_conflicts;
drop trigger catalog_push_kinds on item_kinds;
drop trigger catalog_push_items on item_rows;
drop trigger catalog_push_item_links on item_links;
drop trigger catalog_push_delegations on standing_delegations;
drop trigger catalog_push_time_labor on time_labor;
drop trigger catalog_push_agents on agents;
drop trigger catalog_push_routines on routines;
drop trigger catalog_push_job_installs on job_installs;
drop trigger catalog_push_publications on publications;
drop trigger catalog_push_sources on sources;
drop trigger catalog_push_grants on grants;
drop trigger catalog_push_teams on teams;
drop trigger catalog_push_team_members on team_members;
drop trigger catalog_push_runs on runs;
drop trigger catalog_push_listeners on listeners;
drop trigger catalog_push_tokens on tokens;
drop trigger catalog_push_saved_queries on saved_queries;
drop trigger catalog_push_guest_links on guest_links;
drop trigger catalog_push_bundles on bundles;
drop trigger catalog_push_status_editions on status_editions;
drop trigger catalog_push_workspace_mirrors on workspace_mirrors;
drop trigger catalog_push_scopes on scopes;

-- A space's change reaches every part: each names the spaces it sits in.
create trigger catalog_push_workspaces after insert or update or delete on workspaces for each row execute function catalog_push_queue('*', 'kind,name,slug,owner_user_id,disabled_at,scope,program,level');
create trigger catalog_push_documents after insert or delete or update of name, slug, workspace_id on documents for each row execute function catalog_mark_documents();
create trigger catalog_push_terms after insert or update or delete on glossary_terms for each row execute function catalog_push_queue('terms');
create trigger catalog_push_registries after insert or update or delete on decision_registries for each row execute function catalog_push_queue('records,standards,items');
create trigger catalog_push_decisions after insert or update or delete on decisions for each row execute function catalog_mark_decisions();
create trigger catalog_push_editions after insert or update or delete on standard_editions for each row execute function catalog_push_queue('standards,approvals');
create trigger catalog_push_exceptions after insert or update or delete on standard_exceptions for each row execute function catalog_push_queue('standards,approvals');
create trigger catalog_push_conflicts after insert or update or delete on standard_conflicts for each row execute function catalog_push_queue('standards,approvals');
create trigger catalog_push_kinds after insert or update or delete on item_kinds for each row execute function catalog_push_queue('kinds,items,goals,people,approvals,delegations,runners');
create trigger catalog_push_items after insert or delete or update of key, title, state, class, labels, holders, parent_id, owner_kind, owner_id, scope, delegated_agent, kind_id, events, workspace_id, plan_id, discarded, state_since, asker_id, claim_user, claim_agent, claim_run, ticks on item_rows for each row execute function catalog_mark_items();
create trigger catalog_push_item_links after insert or delete on item_links for each row execute function catalog_mark_item_links();
create trigger catalog_push_delegations after insert or update or delete on standing_delegations for each row execute function catalog_push_queue('delegations,runners');
create trigger catalog_push_time_labor after insert or update or delete on time_labor for each row execute function catalog_push_queue('labor');
create trigger catalog_push_agents after insert or delete or update of name, client, host, user_id, revoked_at on agents for each row execute function catalog_push_queue('runners,delegations,runs', 'name,client,host,user_id,revoked_at');
create trigger catalog_push_routines after insert or update or delete on routines for each row execute function catalog_push_queue('runners', 'number,name,delegation_id,trigger,handout,pack,paused,ended_at,made_by');
create trigger catalog_push_job_installs after insert or update or delete on job_installs for each row execute function catalog_push_queue('runners', 'workspace_id,template,mode,acts,model,budget,guidance,trigger,on_by,people,request,installed_by,removed_at');
create trigger catalog_push_publications after insert or delete or update of name, workspace_id, document_id, target, formats, trigger, audience, enabled, approval on publications for each row execute function catalog_push_queue('runners', 'name,workspace_id,document_id,target,formats,trigger,audience,enabled,approval');
create trigger catalog_push_sources after insert or delete or update of name, slug, connector, workspace_id, every_minutes, enabled, approval on sources for each row execute function catalog_push_queue('runners,goals,kinds,delegations', 'name,slug,connector,workspace_id,every_minutes,enabled,approval');
create trigger catalog_push_grants after insert or update or delete on grants for each row execute function catalog_push_queue('workspaces');
create trigger catalog_push_teams after insert or update or delete on teams for each row execute function catalog_push_queue('around,items,goals,approvals');
create trigger catalog_push_team_members after insert or delete on team_members for each row execute function catalog_push_queue('around,workspaces');
create trigger catalog_push_runs after insert or delete or update of ended, handout, seat, agent_id, user_id, events on runs for each row execute function catalog_mark_runs();
create trigger catalog_push_run_spend after insert on run_spend for each row execute function catalog_mark_runs();
create trigger catalog_push_run_items after insert on item_events for each row when (new.run is not null) execute function catalog_mark_runs();
create trigger catalog_push_listeners after insert or delete or update of machine, apps on listeners for each row execute function catalog_push_queue('around', 'machine,apps');
create trigger catalog_push_tokens after insert or delete or update of name, revoked_at, expires_at on tokens for each row execute function catalog_push_queue('around', 'name,revoked_at,expires_at');
create trigger catalog_push_saved_queries after insert or delete or update of name, slug, owner_id, workspace_id on saved_queries for each row execute function catalog_push_queue('around', 'name,slug,owner_id,workspace_id');
create trigger catalog_push_guest_links after insert or delete or update of revoked_at, expires_at on guest_links for each row execute function catalog_push_queue('around', 'revoked_at,expires_at');
create trigger catalog_push_bundles after insert or delete or update of name, slug, stewards, listed on bundles for each row execute function catalog_push_queue('around', 'name,slug,stewards,listed');
create trigger catalog_push_status_editions after insert or delete or update of state, since, until, owner_id, published_at on status_editions for each row execute function catalog_push_queue('around', 'state,since,until,owner_id,published_at');
create trigger catalog_push_workspace_mirrors after insert or delete or update of tracker, site, project, live, cut_at on workspace_mirrors for each row execute function catalog_push_queue('around,people', 'tracker,site,project,live,cut_at');
create trigger catalog_push_scopes after insert or delete or update of name, kind, parent, steward on scopes for each row execute function catalog_push_queue('around,labor,approvals', 'name,kind,parent,steward');
-- A person's name or email is how every part names them; a new or gone person reaches the spaces and what the hub holds around them.
create trigger catalog_push_users_named after update of email, display_name, disabled_at on users for each row execute function catalog_push_queue('*', 'email,display_name,disabled_at');
create trigger catalog_push_users after insert or delete on users for each row execute function catalog_push_queue('workspaces,around');
