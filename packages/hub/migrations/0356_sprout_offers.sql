-- locks: item_rows, sprout_conversation_rows, sprout_turn_rows, users, orgs
-- Work a person asked Sprout for in a chat that needs an agent of its own
-- (ORC-0069 points 3, 4, 5, and 10): the card Sprout showed, held until its
-- person presses Start or Not now, or the order they gave. The card files
-- nothing: its lines stay here until the press.
create table sprout_offers (
  id text primary key,
  conversation_id text not null references sprout_conversation_rows(id) on delete cascade,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  -- The work as Sprout wrote it, and as its person sent it once they pressed Start: {title, done, template}.
  work jsonb not null,
  -- starting is the moment between the press and its answer: one press starts once.
  state text not null default 'waiting' check (state in ('waiting', 'starting', 'started', 'dropped')),
  -- The item it became, and what the start said.
  item_id text references item_rows(id) on delete set null,
  result text,
  -- Whether Sprout has been told how it ended, with a message of the person's.
  told boolean not null default false,
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  settled_at timestamptz
);
create index sprout_offers_open on sprout_offers (conversation_id) where state in ('waiting', 'starting') or not told;

-- What the runs of one item may spend on the model, in US dollars, as its
-- person set it on the card. It counts from `since`: a new start gives it
-- the same again.
create table run_budgets (
  item_id text primary key references item_rows(id) on delete cascade,
  org_id text not null references orgs(id),
  usd numeric(10, 2) not null check (usd > 0),
  since timestamptz not null default now()
);

-- A turn may now be cut by the budget its person gave the run.
alter table sprout_turn_rows drop constraint if exists sprout_turns_limit_hit_check;
alter table sprout_turn_rows drop constraint if exists sprout_turn_rows_limit_hit_check;
alter table sprout_turn_rows add constraint sprout_turn_rows_limit_hit_check check (limit_hit in ('steps', 'cost', 'allowance', 'budget')) not valid;

-- Each time a person asked Sprout for something no agent here makes, by the
-- kind of thing it would have made: never who asked, where, or their words.
create table sprout_gaps (
  id text primary key,
  org_id text not null references orgs(id),
  at timestamptz not null default now(),
  makes text not null
);
create index sprout_gaps_at on sprout_gaps (org_id, at);
