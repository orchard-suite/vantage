-- A work kind's Backlog is the Ranked view now (VAN-3168): the same list in
-- rank order a roadmap kind draws. Every kept display that named the
-- backlog view names ranked: a person's and an organization's view
-- choices, the per-view choices kept under `display.backlog`, and a
-- space's defaults for everyone in its settings.
insert into person_prefs (user_id, name, value, updated_at)
  select user_id, 'display.ranked', value, updated_at from person_prefs where name = 'display.backlog'
  on conflict (user_id, name) do nothing;
delete from person_prefs where name = 'display.backlog';
update person_prefs set value = replace(value::text, '"backlog"', '"ranked"')::jsonb where name = 'display.view' and value::text like '%"backlog"%';

insert into org_prefs (org_id, name, value, updated_by, updated_at)
  select org_id, 'display.ranked', value, updated_by, updated_at from org_prefs where name = 'display.backlog'
  on conflict (org_id, name) do nothing;
delete from org_prefs where name = 'display.backlog';
update org_prefs set value = replace(value::text, '"backlog"', '"ranked"')::jsonb where name = 'display.view' and value::text like '%"backlog"%';

update workspaces set settings = jsonb_set(settings, '{displays}', replace((settings -> 'displays')::text, '"backlog"', '"ranked"')::jsonb)
  where settings ? 'displays' and (settings -> 'displays')::text like '%"backlog"%';
