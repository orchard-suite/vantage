-- A turn moves to a big job's budget by itself (ORC-0063 point 6), where a
-- person once sent it to the background. What an admin set for one becomes
-- what a big job may take. The old names stay until no pod reads them.
update orgs set settings = jsonb_set(settings, '{hub}', (settings->'hub')
    || case when settings->'hub' ? 'SPROUT_BACKGROUND_USD' then jsonb_build_object('SPROUT_BIG_JOB_USD', settings->'hub'->'SPROUT_BACKGROUND_USD') else '{}'::jsonb end
    || case when settings->'hub' ? 'SPROUT_BACKGROUND_STEPS' then jsonb_build_object('SPROUT_BIG_JOB_STEPS', settings->'hub'->'SPROUT_BACKGROUND_STEPS') else '{}'::jsonb end)
  where jsonb_typeof(settings->'hub') = 'object' and settings->'hub' ?| array['SPROUT_BACKGROUND_USD', 'SPROUT_BACKGROUND_STEPS'];
