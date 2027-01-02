-- What a desk does when a problem comes in again (VAN-3223): each row is one
-- saved version of a short list of steps, and the newest version of each
-- holds. The ones before it stay, so a ticket's history can be read against
-- what the steps were. A ticket keeps which list it follows and the steps
-- done, folded from its `play` events like every other column of its row.
-- locks: orgs, workspaces, users, items, item_rows, ai_asks
create table playbook_plays (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  play text not null,
  body jsonb,
  by text,
  at timestamptz not null default now()
);
comment on column playbook_plays.body is 'null once it was taken out';
create index playbook_plays_newest on playbook_plays (workspace_id, play, at desc);
create trigger shared_playbook_plays after insert or update or delete on playbook_plays for each row execute function shared_bump('rules');

-- A reply Sprout wrote for a person to send, kept with the print of what it
-- was written from, as an item's summary is.
create table reply_drafts (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  item_id text not null references item_rows(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  print text not null,
  facts text,
  names jsonb not null,
  asked_at timestamptz not null default now(),
  taken_at timestamptz,
  ended_at timestamptz,
  outcome text check (outcome in ('written', 'failed')),
  said jsonb,
  note text
);
create unique index reply_drafts_open on reply_drafts (item_id, print) where ended_at is null;
create index reply_drafts_waiting on reply_drafts (asked_at) where ended_at is null;
create index reply_drafts_kept on reply_drafts (item_id, ended_at desc);

alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk', 'explain', 'standing', 'review', 'voice', 'item', 'approval', 'reply'));

alter table item_rows add column play jsonb;
create or replace view items as select * from item_rows where discarded is null;
analyze item_rows;
