-- locks: item_rows, users, orgs, ai_asks
-- Summarize with Sprout on an item's page. Each row is one summary: the
-- facts it was asked to say, until it is written, and then its words. Its
-- print is made from those facts, so a reader who sees the same facts gets
-- the same words with no model call, and one who sees less gets their own.
-- It says nothing of the item's own history: no event names it.
create table item_summaries (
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
-- Two people who open one item at once wait on one write.
create unique index item_summaries_open on item_summaries (item_id, print) where ended_at is null;
create index item_summaries_waiting on item_summaries (asked_at) where ended_at is null;
create index item_summaries_kept on item_summaries (item_id, ended_at desc);

alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk', 'explain', 'standing', 'review', 'voice', 'item'));
