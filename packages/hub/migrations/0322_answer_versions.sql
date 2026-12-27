-- Answers that have not changed (VAN-3123): the frame around every page
-- carries a version, and a browser that holds the current one is told so
-- for one small statement. The version is made of numbers that move when
-- what the frame shows moves, and stand still otherwise:
--
-- * More of the organization's shared numbers (shared_versions): its
--   settings, its reach (who manages whom, who reads its analytics), its
--   documents, its records, and its journals. A trigger moves each in the writer's
--   own transaction, as 0302 does, and only for a change a page shows.
-- * The reader's own number (reader_versions): their preferences,
--   favorites, stars, visits, snoozes, and the approvals another system
--   holds for them. A statement's trigger moves each person's number once,
--   in the order of their ids, so two writes that wake the same people
--   take their rows in one order.
-- * The Inbox row's number (desk_rows.n): taken from a sequence whenever
--   the row's content changes, so a row built again from nothing never
--   reuses a number it had.
-- * The items a page shows (the `items` set): the worker moves it as it
--   folds the feed (models/kind-counts.ts), never an item's own write.
--
-- Every table this step locks is taken first, in the order the hub's own
-- writes take them: an organization's settings, then its people's, its
-- agents and their delegations, its jobs; a document's save, its folders
-- and what narrows it; a record's registry, then the record; a journal's
-- day; a person's own rows; the worker's Inbox rows.
-- locks: orgs, org_prefs, person_managers, analytics_grants, agents, standing_delegations, job_installs, documents, folders, things, restrictions, sensitive_marks, bundle_members, decision_registries, decisions, standard_editions, journal_days, person_prefs, workspace_favorites, stars, recent_visits, item_snoozes, catalog_waits, desk_rows

-- The organization a row belongs to is named by one of its columns.
create function shared_bump_by() returns trigger language plpgsql as $$
declare
  was text;
  now_in text;
begin
  if tg_op <> 'INSERT' then
    was := to_jsonb(old) ->> tg_argv[1];
  end if;
  if tg_op <> 'DELETE' then
    now_in := to_jsonb(new) ->> tg_argv[1];
  end if;
  insert into shared_versions (org_id, set, n)
    select o, tg_argv[0], 1 from (select distinct o from unnest(array[was, now_in]) o where o is not null) x
    on conflict (org_id, set) do update set n = shared_versions.n + 1;
  return null;
end;
$$;

-- A row that names only its space belongs to the space's organization.
create function shared_bump_space() returns trigger language plpgsql as $$
declare
  spaces text[];
begin
  if tg_op <> 'INSERT' then
    spaces := array[old.workspace_id];
  end if;
  if tg_op <> 'DELETE' then
    spaces := spaces || new.workspace_id;
  end if;
  insert into shared_versions (org_id, set, n)
    select distinct w.org_id, tg_argv[0], 1 from workspaces w where w.id = any(spaces)
    on conflict (org_id, set) do update set n = shared_versions.n + 1;
  return null;
end;
$$;

-- Settings: what an organization keeps for itself and its people.
create trigger shared_orgs_changed after update on orgs for each row
  when ((old.name, old.slug, old.settings) is distinct from (new.name, new.slug, new.settings))
  execute function shared_bump_by('settings', 'id');
create trigger shared_org_prefs after insert or delete on org_prefs for each row execute function shared_bump('settings');
create trigger shared_org_prefs_changed after update on org_prefs for each row when (old.* is distinct from new.*) execute function shared_bump('settings');
create trigger shared_agents after insert or delete on agents for each row execute function shared_bump('settings');
create trigger shared_agents_changed after update on agents for each row when (old.* is distinct from new.*) execute function shared_bump('settings');
create trigger shared_delegations after insert or delete on standing_delegations for each row execute function shared_bump('settings');
create trigger shared_delegations_changed after update on standing_delegations for each row when (old.* is distinct from new.*) execute function shared_bump('settings');
create trigger shared_jobs after insert or delete on job_installs for each row execute function shared_bump('settings');
create trigger shared_jobs_changed after update on job_installs for each row when (old.* is distinct from new.*) execute function shared_bump('settings');
create trigger shared_registries after insert or delete on decision_registries for each row execute function shared_bump('settings');
create trigger shared_registries_changed after update on decision_registries for each row when (old.* is distinct from new.*) execute function shared_bump('settings');

-- Reach: who manages whom, and who reads a scope's analytics, which open spaces beyond a reader's own.
create trigger shared_managers after insert or delete on person_managers for each row execute function shared_bump('reach');
create trigger shared_managers_changed after update on person_managers for each row when (old.* is distinct from new.*) execute function shared_bump('reach');
create trigger shared_analytics after insert or delete on analytics_grants for each row execute function shared_bump('reach');
create trigger shared_analytics_changed after update on analytics_grants for each row when (old.* is distinct from new.*) execute function shared_bump('reach');

-- Documents: which there are, where, by what name and form, and what narrows who reads them.
-- A save moves the head on every save; only a document whose form the worker has not kept yet reads its form from the head.
create trigger shared_documents after insert or delete on documents for each row execute function shared_bump('documents');
create trigger shared_documents_changed after update on documents for each row
  when ((old.workspace_id, old.name, old.slug, old.form, old.folder_id) is distinct from (new.workspace_id, new.name, new.slug, new.form, new.folder_id)
        or (new.form is null and old.head_version_id is distinct from new.head_version_id))
  execute function shared_bump('documents');
create trigger shared_folders after insert or delete on folders for each row execute function shared_bump('documents');
create trigger shared_folders_changed after update on folders for each row when (old.* is distinct from new.*) execute function shared_bump('documents');
-- A restriction on a page or a section hides the document that holds it: only where one sits, or whether it is gone, moves the number.
-- A new thing has no restriction yet, and an item's or a record's thing is never one a restriction reads.
create trigger shared_things after delete on things for each row when (old.kind in ('page', 'section')) execute function shared_bump('documents');
create trigger shared_things_changed after update on things for each row
  when (old.kind in ('page', 'section') and (old.home_id, old.deleted_at) is distinct from (new.home_id, new.deleted_at))
  execute function shared_bump('documents');
create trigger shared_restrictions after insert or delete on restrictions for each row execute function shared_bump('documents');
create trigger shared_restrictions_changed after update on restrictions for each row when (old.* is distinct from new.*) execute function shared_bump('documents');
create trigger shared_sensitive after insert or delete on sensitive_marks for each row execute function shared_bump('documents');
create trigger shared_sensitive_changed after update on sensitive_marks for each row when (old.* is distinct from new.*) execute function shared_bump('documents');
create trigger shared_bundle_members after insert or delete on bundle_members for each row execute function shared_bump_space('documents');
create trigger shared_bundle_members_changed after update on bundle_members for each row when (old.* is distinct from new.*) execute function shared_bump_space('documents');

-- Records: which there are, in which registry, under what title; and each standard's published edition.
create trigger shared_decisions after insert or delete on decisions for each row execute function shared_bump('records');
create trigger shared_decisions_changed after update on decisions for each row
  when ((old.registry_id, old.number, old.title) is distinct from (new.registry_id, new.number, new.title))
  execute function shared_bump('records');
create trigger shared_editions after insert or delete on standard_editions for each row execute function shared_bump('records');
create trigger shared_editions_changed after update on standard_editions for each row
  when ((old.scope, old.version, old.state) is distinct from (new.scope, new.version, new.state))
  execute function shared_bump('records');

-- Journals: whether a day has a page; its words change nothing a frame shows.
create trigger shared_journal_days after insert or delete on journal_days for each row execute function shared_bump('journals');
create trigger shared_journal_days_changed after update on journal_days for each row
  when ((old.workspace_id, old.day, old.size > 0) is distinct from (new.workspace_id, new.day, new.size > 0))
  execute function shared_bump('journals');

-- A person's own number.
create table reader_versions (
  user_id text primary key,
  n bigint not null
);

-- Moves the number of every person a statement changed a row of, once each, in the order of their ids.
create function reader_bump() returns trigger language plpgsql as $$
begin
  insert into reader_versions (user_id, n)
    select distinct user_id, 1 from changed where user_id is not null order by user_id
    on conflict (user_id) do update set n = reader_versions.n + 1;
  return null;
end;
$$;

create trigger reader_prefs_in after insert on person_prefs referencing new table as changed for each statement execute function reader_bump();
create trigger reader_prefs_up after update on person_prefs referencing new table as changed for each statement execute function reader_bump();
create trigger reader_prefs_out after delete on person_prefs referencing old table as changed for each statement execute function reader_bump();
create trigger reader_favorites_in after insert on workspace_favorites referencing new table as changed for each statement execute function reader_bump();
create trigger reader_favorites_up after update on workspace_favorites referencing new table as changed for each statement execute function reader_bump();
create trigger reader_favorites_out after delete on workspace_favorites referencing old table as changed for each statement execute function reader_bump();
create trigger reader_stars_in after insert on stars referencing new table as changed for each statement execute function reader_bump();
create trigger reader_stars_up after update on stars referencing new table as changed for each statement execute function reader_bump();
create trigger reader_stars_out after delete on stars referencing old table as changed for each statement execute function reader_bump();
create trigger reader_visits_in after insert on recent_visits referencing new table as changed for each statement execute function reader_bump();
create trigger reader_visits_up after update on recent_visits referencing new table as changed for each statement execute function reader_bump();
create trigger reader_visits_out after delete on recent_visits referencing old table as changed for each statement execute function reader_bump();
create trigger reader_snoozes_in after insert on item_snoozes referencing new table as changed for each statement execute function reader_bump();
create trigger reader_snoozes_up after update on item_snoozes referencing new table as changed for each statement execute function reader_bump();
create trigger reader_snoozes_out after delete on item_snoozes referencing old table as changed for each statement execute function reader_bump();

-- The approvals another system holds for a person: each read of the catalog stamps its row, and only what it holds moves the number.
create function reader_bump_row() returns trigger language plpgsql as $$
begin
  insert into reader_versions (user_id, n)
    select distinct u, 1 from unnest(array[case when tg_op <> 'INSERT' then old.user_id end, case when tg_op <> 'DELETE' then new.user_id end]) u where u is not null order by u
    on conflict (user_id) do update set n = reader_versions.n + 1;
  return null;
end;
$$;
create trigger reader_waits after insert or delete on catalog_waits for each row execute function reader_bump_row();
create trigger reader_waits_changed after update on catalog_waits for each row
  when ((old.user_id, old.blueprint, old.rows, old.total, old.error) is distinct from (new.user_id, new.blueprint, new.rows, new.total, new.error))
  execute function reader_bump_row();

-- The Inbox row's number. Building a row again with the same content keeps it.
create sequence desk_versions;
alter table desk_rows add column n bigint not null default nextval('desk_versions');
create function desk_moved() returns trigger language plpgsql as $$
begin
  if (old.desk, old.open_work, old.count, old.floor) is distinct from (new.desk, new.open_work, new.count, new.floor) then
    new.n := nextval('desk_versions');
  else
    new.n := old.n;
  end if;
  return new;
end;
$$;
create trigger desk_moved before update on desk_rows for each row execute function desk_moved();
