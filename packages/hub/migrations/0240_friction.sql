-- Each person's friction score as a read model (VAN-3196): one count per
-- person, day, measure, and part, in the hub's time zone. The Inbox
-- builder writes the day's cards; a worker pass writes the rest from
-- history. A page and the text read the rows and never count.
create table person_days (
  org_id text not null references orgs (id),
  user_id text not null references users (id) on delete cascade,
  day date not null,
  measure text not null,
  part text not null default '',
  n integer not null,
  primary key (org_id, user_id, day, measure, part)
);
create index person_days_user on person_days (user_id, day);

-- Each version the hub ran, and when a process first ran it, so a number
-- that turns the wrong way after a release names the release.
create table hub_releases (
  version text primary key,
  at timestamptz not null default now()
);

-- How many questions the agent asked its person in a turn, through its
-- question tool; null where the hook that sent the turn does not say.
alter table journal_turns add column asked integer;
-- A turn a hub wake started, which its person did not type.
alter table journal_turns add column woken boolean not null default false;

-- When a stop last sent a session back to its pieces (VAN-3131).
alter table runs add column sent_back_at timestamptz;

-- Turns a wake started that still hold their words.
update journal_turns set woken = true where words like 'Person: Vantage: your order %';
