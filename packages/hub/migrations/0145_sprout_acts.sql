-- An act Sprout made that reaches other people, held until its person
-- sends it from the card in the conversation (ORC-0068). The row keeps the
-- call exactly as it will be made, so Send sends what the card showed and
-- nothing else. It goes with its conversation.
create table sprout_acts (
  id text primary key,
  conversation_id text not null references sprout_conversations(id) on delete cascade,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  -- A tool of the hub's own, or one the runtime's gate holds.
  via text not null check (via in ('hub', 'gate')),
  tool text not null,
  -- The call's inputs, as Sprout gave them.
  args jsonb not null,
  -- The card's first line, so Sprout can be told which act ended how.
  title text not null,
  -- The runtime's own id for the act it holds, for a gate tool.
  gate_act text,
  -- sending is the moment between the person's click and the answer: one click sends once.
  state text not null default 'waiting' check (state in ('waiting', 'sending', 'sent', 'cancelled', 'failed')),
  -- What it answered once settled, cut short.
  result text,
  -- Whether Sprout has been told how it ended, with a message of the person's.
  told boolean not null default false,
  created_at timestamptz not null default now(),
  -- When the person's click took it.
  taken_at timestamptz,
  settled_at timestamptz
);
create index sprout_acts_open on sprout_acts (conversation_id) where state in ('waiting', 'sending') or not told;
