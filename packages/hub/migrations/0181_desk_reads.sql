-- The Desk arrives read (VAN-5042 point 13): once each morning, for each
-- person who has it on, Sprout reads their open Desk cards in one call and
-- keeps a pick and a one-line reason on each. One row is one person's read
-- of one of their days: its claim, how it ended, and what it said of each
-- card, with the card's print so a card that changed since says so.
create table sprout_desk_reads (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  day date not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  outcome text check (outcome in ('read', 'empty', 'refused', 'failed')),
  -- Why it ended as it did, for a read that read nothing.
  note text,
  -- [{ row, print, pick, reason }], one per card it read.
  cards jsonb not null default '[]',
  cost_usd numeric(12, 6) not null default 0,
  primary key (user_id, day)
);

-- A read's call counts in the person's use and limits like every small ask.
alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk'));
