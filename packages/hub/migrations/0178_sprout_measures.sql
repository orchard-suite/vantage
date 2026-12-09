-- Sprout's six measures (VAN-5032), counted and never read from a
-- conversation. A turn says whether it called a tool outside the hub: an
-- outside tool through the runtime's gate, or the web. Each act kept for
-- a person's Send leaves a line when it is held and when it ends, apart
-- from its conversation, so the count outlives a deleted conversation.
alter table sprout_turns add column outside boolean not null default false;

create table sprout_act_counts (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  via text not null check (via in ('hub', 'gate')),
  outcome text not null check (outcome in ('held', 'sent', 'cancelled', 'failed')),
  created_at timestamptz not null default now()
);
create index sprout_act_counts_by_org on sprout_act_counts (org_id, created_at);

analyze sprout_turns;
