-- The background mode's last marks go, a release after the hub stopped
-- reading them (ORC-0063 point 6): the budget a message carried, and the
-- settings a big job's took over in 0338.
alter table sprout_queue drop column background;
update orgs set settings = jsonb_set(settings, '{hub}', (settings->'hub') - 'SPROUT_BACKGROUND_USD' - 'SPROUT_BACKGROUND_STEPS')
  where jsonb_typeof(settings->'hub') = 'object' and settings->'hub' ?| array['SPROUT_BACKGROUND_USD', 'SPROUT_BACKGROUND_STEPS'];
