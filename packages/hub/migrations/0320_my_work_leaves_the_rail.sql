-- My work left the rail (VAN-5044 point 4): its work is Orchestrate's List.
-- Whoever always showed My work always shows Orchestrate, and whoever opened
-- the hub on My work opens it on Orchestrate, at the List.
insert into person_prefs (user_id, name, value, updated_at)
  select user_id, 'orchestrate.look', '"list"'::jsonb, updated_at from person_prefs where name = 'start.page' and value = '"mine"'::jsonb
  on conflict (user_id, name) do nothing;
insert into person_prefs (user_id, name, value, updated_at)
  select user_id, 'rail.orchestrate', '"show"'::jsonb, updated_at from person_prefs where name = 'rail.mine' and value = '"show"'::jsonb
  on conflict (user_id, name) do nothing;
update person_prefs set value = '"orchestrate"'::jsonb where name = 'start.page' and value = '"mine"'::jsonb;
delete from person_prefs where name = 'rail.mine';

insert into org_prefs (org_id, name, value, updated_by, updated_at)
  select org_id, 'rail.orchestrate', '"show"'::jsonb, updated_by, updated_at from org_prefs where name = 'rail.mine' and value = '"show"'::jsonb
  on conflict (org_id, name) do nothing;
update org_prefs set value = '"orchestrate"'::jsonb where name = 'start.page' and value = '"mine"'::jsonb;
delete from org_prefs where name = 'rail.mine';
