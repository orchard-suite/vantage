-- The title judge reads as the cold reader on the hub's writing model, and
-- an organization only turns it on (VAN-0023): a judge that named a model
-- is on, and the model and its pass bars are gone.
update orgs
   set settings = jsonb_set(settings, '{title-judge}', ((settings -> 'title-judge') - 'model' - 'bars') || jsonb_build_object('on', coalesce(settings #>> '{title-judge,model}', '') <> ''))
 where jsonb_typeof(settings -> 'title-judge') = 'object';
