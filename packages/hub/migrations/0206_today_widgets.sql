-- Today's sections become widgets (VAN-5058 point 4): a person keeps what
-- they hid and the size of each, and the hub places them. What a person or
-- an organization hid comes across; Ask Sprout's section is the sprout
-- widget now. The order they kept has no home: the hub places each widget.
insert into person_prefs (user_id, name, value)
select user_id, 'today.widgets', jsonb_build_object(
    'hidden', coalesce((select jsonb_agg(case when h = 'ask' then 'sprout' else h end) from jsonb_array_elements_text(value -> 'hidden') h), '[]'::jsonb),
    'sizes', '{}'::jsonb)
  from person_prefs where name = 'today.sections' and jsonb_typeof(value -> 'hidden') = 'array'
on conflict (user_id, name) do nothing;
delete from person_prefs where name = 'today.sections';

insert into org_prefs (org_id, name, value)
select org_id, 'today.widgets', jsonb_build_object(
    'hidden', coalesce((select jsonb_agg(case when h = 'ask' then 'sprout' else h end) from jsonb_array_elements_text(value -> 'hidden') h), '[]'::jsonb),
    'sizes', '{}'::jsonb)
  from org_prefs where name = 'today.sections' and jsonb_typeof(value -> 'hidden') = 'array'
on conflict (org_id, name) do nothing;
delete from org_prefs where name = 'today.sections';
