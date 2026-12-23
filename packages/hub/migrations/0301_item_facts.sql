-- Each item's kept facts (VAN-3123 point 1): worked out once, in the
-- order changes happened, and read by every page. One module writes these
-- tables (src/tracking/item-facts.ts); the read model's first pass fills
-- them and analyzes each.
-- A trigger below marks a change to something the facts read that is no
-- event on the feed. Marks are only ever added, never updated, so writers
-- at once never wait on each other's mark; the facts pass deletes exactly
-- the marks it read.
-- They hold no foreign key to the item's row: a key's check would lock the
-- row and wait on the item's own write, and the save that works its facts
-- out would wait on another item. An item's row deleted leaves a mark, and
-- the pass deletes its facts.
-- Every table this step locks is taken first, in the order the hub's own
-- writes take them: a source's run writes its runs and what it observed,
-- then items; an item's write takes its row, then its kind's; a record's
-- write takes the record, then its citations.
-- locks: source_runs, observed_items, item_rows, item_kinds, decisions, links, standard_conflicts, catalog_runs, grants, team_members, workspaces

create table item_facts (
  item_id text primary key,
  org_id text not null,
  -- The item's own scope, else its space's, else its sister space's.
  scope text,
  -- The program its space serves, else its sister space's.
  program text,
  -- An open order holds it, or an item above it.
  held boolean not null,
  -- Where it stands for a person who wants to start work (READINESS_SQL).
  ready text not null,
  -- When a fact that reads the clock next changes: a claim runs out, or the day it starts comes.
  due_at timestamptz,
  -- The feed position it was worked out at.
  position bigint not null
);
create index item_facts_scope on item_facts (org_id, scope);
create index item_facts_program on item_facts (org_id, program) where program is not null;
create index item_facts_due on item_facts (due_at) where due_at is not null;

-- One row for each item and each item above it, with the levels between.
create table item_above (
  item_id text not null,
  above_id text not null,
  depth int not null,
  primary key (item_id, above_id)
);
create index item_above_under on item_above (above_id, depth);

-- One row for each thing an item's facts read: an item, a space, a person,
-- a record, a clash, a catalog run, or a source. A change to it finds the
-- rows to work out again.
create table item_fact_reads (
  thing text not null,
  ref text not null,
  item_id text not null,
  primary key (thing, ref, item_id)
);
create index item_fact_reads_item on item_fact_reads (item_id);

create table item_fact_marks (
  id bigint generated always as identity primary key,
  thing text not null,
  ref text not null
);

-- The moment a day starts in the hub's zone; the hub writes it with the zone each time it migrates.
create or replace function hub_day_starts(day text) returns timestamptz language sql stable as $$ select (day::date)::timestamp at time zone 'UTC' $$;

-- One mark from a row: the trigger's first argument is the thing, its second the column that names it.
create function item_fact_mark() returns trigger language plpgsql as $$
declare
  r jsonb;
begin
  if tg_op = 'DELETE' then
    r := to_jsonb(old);
  else
    r := to_jsonb(new);
  end if;
  if r ->> tg_argv[1] is not null then
    insert into item_fact_marks (thing, ref) values (tg_argv[0], r ->> tg_argv[1]);
  end if;
  if tg_op = 'UPDATE' and to_jsonb(old) ->> tg_argv[1] is distinct from r ->> tg_argv[1] and to_jsonb(old) ->> tg_argv[1] is not null then
    insert into item_fact_marks (thing, ref) values (tg_argv[0], to_jsonb(old) ->> tg_argv[1]);
  end if;
  return null;
end;
$$;

-- Many rows at once (a source's run, a citation index, a space deleted): one mark for each thing they name.
create function item_fact_marks_of() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    execute format('insert into item_fact_marks (thing, ref) select distinct %L, %I from gone where %I is not null %s', tg_argv[0], tg_argv[1], tg_argv[1], coalesce(tg_argv[2], ''));
  else
    execute format('insert into item_fact_marks (thing, ref) select distinct %L, %I from came where %I is not null %s', tg_argv[0], tg_argv[1], tg_argv[1], coalesce(tg_argv[2], ''));
  end if;
  return null;
end;
$$;

-- A record: itself, and the record it would replace.
create function item_fact_mark_decision() returns trigger language plpgsql as $$
declare
  d decisions;
begin
  if tg_op = 'DELETE' then
    d := old;
  else
    d := new;
  end if;
  insert into item_fact_marks (thing, ref) select 'record', x from unnest(array[d.id, d.supersedes_id]) x where x is not null;
  return null;
end;
$$;

-- A clash: itself, and every record its ruling would change.
create function item_fact_mark_conflict() returns trigger language plpgsql as $$
declare
  c standard_conflicts;
begin
  if tg_op = 'DELETE' then
    c := old;
  else
    c := new;
  end if;
  insert into item_fact_marks (thing, ref) values ('conflict', c.number::text);
  insert into item_fact_marks (thing, ref)
    select distinct 'record', x from (select jsonb_array_elements_text(case when jsonb_typeof(c.lines) = 'array' then c.lines else '[]'::jsonb end) x union select c.pick ->> 'amend') y where x is not null;
  return null;
end;
$$;

create trigger item_facts_rows after update of workspace_id, scope, kind_id on item_rows for each row
  when (old.workspace_id is distinct from new.workspace_id or old.scope is distinct from new.scope or old.kind_id is distinct from new.kind_id)
  execute function item_fact_mark('item', 'id');
create trigger item_facts_rows_gone after delete on item_rows referencing old table as gone for each statement execute function item_fact_marks_of('item', 'id');
create trigger item_facts_kinds after update of definition on item_kinds for each row when (old.definition is distinct from new.definition) execute function item_fact_mark('kind', 'id');
create trigger item_facts_spaces after update of scope, program, sister_id, owner_user_id on workspaces for each row
  when ((old.scope, old.program, old.sister_id, old.owner_user_id) is distinct from (new.scope, new.program, new.sister_id, new.owner_user_id))
  execute function item_fact_mark('space', 'id');
create trigger item_facts_grants after insert or update or delete on grants for each row execute function item_fact_mark('space', 'workspace_id');
create trigger item_facts_members after insert or delete on team_members for each row execute function item_fact_mark('user', 'user_id');
create trigger item_facts_decisions after insert or delete or update of status, revision, supersedes_id on decisions for each row execute function item_fact_mark_decision();
create trigger item_facts_conflicts after insert or delete or update of state, pick, lines on standard_conflicts for each row execute function item_fact_mark_conflict();
create trigger item_facts_runs after insert or delete or update of state, ended_at on catalog_runs for each row execute function item_fact_mark('run', 'run_id');
create trigger item_facts_source_runs after insert or update of status, finished_at on source_runs for each row execute function item_fact_mark('source', 'source_id');
create trigger item_facts_observed_new after insert on observed_items referencing new table as came for each statement execute function item_fact_marks_of('source', 'source_id');
create trigger item_facts_observed_changed after update on observed_items referencing new table as came for each statement execute function item_fact_marks_of('source', 'source_id');
create trigger item_facts_observed_gone after delete on observed_items referencing old table as gone for each statement execute function item_fact_marks_of('source', 'source_id');
create trigger item_facts_cites_new after insert on links referencing new table as came for each statement execute function item_fact_marks_of('item', 'source_id', 'and source_kind = ''item''');
create trigger item_facts_cites_gone after delete on links referencing old table as gone for each statement execute function item_fact_marks_of('item', 'source_id', 'and source_kind = ''item''');
