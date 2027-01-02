-- The words an agent first wrote, where the hub put plainer ones in their
-- place before a person saw them (VAN-0014 point 5). A row is keyed by the
-- write that carried them: an item's event holds the same key, a comment
-- and a record's revision are named by their own id.
-- locks: orgs, card_misses
create table words_first (
  org_id text not null references orgs(id) on delete cascade,
  key text not null,
  was jsonb not null,
  at timestamptz not null default now(),
  primary key (org_id, key)
);

-- Words a person could not follow as an agent first sent them are a miss of
-- their own sort, and how the hub knows the second try from the first.
alter table card_misses drop constraint card_misses_miss_check;
alter table card_misses add constraint card_misses_miss_check check (miss in ('explain', 'question-back', 'refused-ask', 'cold-read', 'cold-title', 'cold-write'));
