-- A version of a record keeps the Sprout conversation it was saved from, so
-- the ruling on it goes back to that conversation (VAN-3146). Only an
-- agent's write in a conversation names one.
alter table decision_revisions add column conversation_id text;
