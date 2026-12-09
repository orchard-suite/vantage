-- A Sprout seat (ORC-0071): one Claude Code process a conversation's run
-- started in Graft. Graft reads it back with its own token before it runs
-- anything: who it acts for, whether it still runs, and what it may spend.
create table sprout_seats (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  conversation_id text not null,
  budget_usd numeric not null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);
create index sprout_seats_closed on sprout_seats (org_id, closed_at);
