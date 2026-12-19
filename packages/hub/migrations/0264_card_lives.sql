-- Each card a person's Inbox held, from the build that first held it to
-- the build that no longer did (VAN-3196): what it asked, how long it
-- waited, and who ended it. The Inbox builder writes it; the friction
-- pages read how each kind of card ends and how long it waits.
create table card_lives (
  org_id text not null references orgs (id),
  user_id text not null references users (id) on delete cascade,
  -- The card's address on the Inbox, and the build that first held this life of it.
  card text not null,
  opened_at timestamptz not null,
  -- When it began to wait, as the card said: before the first build, for a card older than this table.
  since timestamptz not null,
  need text not null,
  what text not null,
  form text not null,
  lane text not null,
  key text not null,
  space text,
  seen_at timestamptz not null,
  gone_at timestamptz,
  -- Who ended it (you, agent, someone, hub), or unknown where no event says; and the act that did.
  fate text,
  how text,
  primary key (user_id, card, opened_at)
);
create index card_lives_open on card_lives (user_id) where gone_at is null;
create index card_lives_org on card_lives (org_id, gone_at);

-- A person's own question and a person's own letting go were counted as
-- the hub's and as a stopped run. The history counts are worked out
-- again; the day's cards stay.
delete from person_days where measure <> 'card';
