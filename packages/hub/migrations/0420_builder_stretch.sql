-- A builder's stretch has a limit of its own (VAN-5106). What an admin set
-- for a big job held builders too, so it stays what holds them.
update orgs set settings = jsonb_set(settings, '{hub,SPROUT_BUILDER_USD}', settings->'hub'->'SPROUT_BIG_JOB_USD')
  where jsonb_typeof(settings->'hub') = 'object' and settings->'hub' ? 'SPROUT_BIG_JOB_USD' and not settings->'hub' ? 'SPROUT_BUILDER_USD';
