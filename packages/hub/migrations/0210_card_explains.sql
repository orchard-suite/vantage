-- Explain on a card (VAN-0014 point 7). A press that no agent answers is
-- Sprout's to write: the page keeps the press here, and a copy that runs
-- Sprout takes it, writes the explanation in one metered call, and marks
-- it done. A row a copy died holding is taken again after a while.
create table card_explains (
  id text primary key,
  org_id text not null references orgs(id),
  item_id text not null,
  card text not null,
  user_id text not null references users(id),
  asked_at timestamptz not null default now(),
  taken_at timestamptz,
  ended_at timestamptz,
  outcome text check (outcome in ('explained', 'failed')),
  note text
);
create index card_explains_open on card_explains (asked_at) where ended_at is null;
create index card_explains_card on card_explains (item_id, card, asked_at);

alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk', 'explain'));
