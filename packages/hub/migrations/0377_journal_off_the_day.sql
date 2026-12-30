-- Your day's Made for you lane leaves the journal out by default (VAN-5056). A save keeps every lane's picks,
-- so a person who changed another lane holds this lane's old default too: it moves to the new one.
-- A lane the person changed stays as they left it.
update person_prefs set value = jsonb_set(value, '{made,journal}', 'false'::jsonb)
  where name = 'day.lanes' and value -> 'made' = '{"journal": true, "delivery": true, "showcase": true}'::jsonb;
update org_prefs set value = jsonb_set(value, '{made,journal}', 'false'::jsonb)
  where name = 'day.lanes' and value -> 'made' = '{"journal": true, "delivery": true, "showcase": true}'::jsonb;
