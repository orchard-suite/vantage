-- My work is Orchestrate's List now (VAN-5044 point 4). The way a person,
-- or an organization, laid My work out is the way the List opens: by whose
-- move is by state.
insert into person_prefs (user_id, name, value, updated_at)
  select user_id, 'orchestrate.list', case value when '"move"'::jsonb then '"state"'::jsonb else value end, updated_at from person_prefs where name = 'mine.lens'
  on conflict (user_id, name) do nothing;
delete from person_prefs where name = 'mine.lens';

insert into org_prefs (org_id, name, value, updated_by, updated_at)
  select org_id, 'orchestrate.list', case value when '"move"'::jsonb then '"state"'::jsonb else value end, updated_by, updated_at from org_prefs where name = 'mine.lens'
  on conflict (org_id, name) do nothing;
delete from org_prefs where name = 'mine.lens';
