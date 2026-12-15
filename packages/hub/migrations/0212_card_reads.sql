-- The daily cold reader judges each card an agent wrote (VAN-0014 point 5).
-- A row is one card read once, with its verdict, so no run reads a card
-- twice. A card that fails is a miss against its writer, of its own sort.
create table card_reads (
  id text primary key,
  org_id text not null references orgs(id),
  item_id text not null,
  card text not null,
  at timestamptz not null default now(),
  pass boolean not null,
  why text not null,
  unique (item_id, card)
);

alter table card_misses drop constraint card_misses_miss_check;
alter table card_misses add constraint card_misses_miss_check check (miss in ('explain', 'question-back', 'refused-ask', 'cold-read'));
