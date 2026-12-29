-- Three things the hub keeps about Sprout's chats, each a count and never a
-- person's words.
-- locks: item_rows, sprout_turn_rows, sprout_turns, users, orgs
--
-- Whether a turn was the daily chief of staff's or another chat's
-- (VAN-5032), kept on the turn itself, so the count outlives a chat its
-- person deletes. The views read every column of the rows, so the turns'
-- is made again.
alter table sprout_turn_rows add column chief boolean not null default false;
create or replace view sprout_turns as select * from sprout_turn_rows where run is null;
update sprout_turn_rows t set chief = true from sprout_conversation_rows c where c.id = t.conversation_id and c.day is not null;
analyze sprout_turn_rows;

-- What people turn Sprout back on, by kind (ORC-4024): the platform team
-- reads these labels and never who, where, or in what words.
create table sprout_correction_groups (
  id text primary key,
  org_id text not null references orgs(id),
  label text not null,
  created_at timestamptz not null default now(),
  unique (org_id, label)
);

-- One answer of Sprout's its person marked with a thumb, or answered with a
-- correction. `said` is one sentence the hub wrote, what was wrong and what
-- the person wanted, with no name and no quote. No tie to the conversation's
-- row, so the count outlives a chat that was deleted. `user_id` is for the
-- person's own friction score alone.
create table sprout_corrections (
  conversation_id text not null,
  turn text not null,
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  at timestamptz not null,
  rating text check (rating in ('up', 'down')),
  rated_at timestamptz,
  -- When the hub read what the person wrote next, and whether it turned the answer back.
  read_at timestamptz,
  corrects boolean not null default false,
  said text,
  group_id text references sprout_correction_groups(id) on delete set null,
  primary key (conversation_id, turn)
);
create index sprout_corrections_at on sprout_corrections (org_id, at) where corrects or rating is not null;
create index sprout_corrections_person on sprout_corrections (org_id, user_id, at);

-- An open item of a person's own that their chief of staff was handed with
-- a message about the same thing, and whether its answer named it.
create table chief_reminders (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  item_id text not null references item_rows(id) on delete cascade,
  day date not null,
  -- The message it was handed with: the same message handed again carries the same items.
  message text not null,
  offered_at timestamptz not null default now(),
  mentioned_at timestamptz,
  primary key (user_id, item_id, day)
);
create index chief_reminders_message on chief_reminders (message);
create index chief_reminders_mentioned on chief_reminders (org_id, mentioned_at) where mentioned_at is not null;
