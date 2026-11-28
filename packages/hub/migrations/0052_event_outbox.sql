-- The estate's broker (VAN-6002). A row here says a broker is set; the hub
-- writes it from its settings when it starts. With none, nothing is kept.
create table event_broker (
  singleton boolean primary key default true check (singleton),
  broker text not null,
  updated_at timestamptz not null default now()
);

-- Each event bound for the broker, written in the same transaction as the
-- event itself, and kept until it is delivered. A failed delivery waits
-- for its next try; nothing is dropped.
create table event_outbox (
  id text primary key,
  org_id text not null references orgs(id),
  type text not null,
  subject text not null,
  time timestamptz not null default now(),
  -- The suite's extension attributes: actor, authority, cause, effects.
  extensions jsonb not null,
  data jsonb not null,
  attempts int not null default 0,
  next_at timestamptz not null default now(),
  last_error text,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index event_outbox_due on event_outbox (org_id, next_at) where delivered_at is null;

