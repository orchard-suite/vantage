-- What the AI gateway counted for a person that no agent of theirs reported
-- (VAN-3081, ORC-4016): one row for each person and day with any, worked
-- out from each read of the gateway (money/gateway-spend.ts), and when each
-- month was read. An organization with a read has a gateway, so there only
-- what was paid by the token counts as spend. And the scope each person
-- works in, by every address the catalog lists for them.
-- locks: orgs, users

create table gateway_reads (
  org_id text not null references orgs(id) on delete cascade,
  month text not null,
  read_at timestamptz not null,
  checked_at timestamptz not null default now(),
  primary key (org_id, month)
);

create table gateway_unreported (
  org_id text not null references orgs(id) on delete cascade,
  -- The person's id, or the address the gateway knows them by where the hub knows nobody by it.
  who text not null,
  user_id text references users(id) on delete cascade,
  month text not null,
  day date not null,
  at timestamptz not null,
  usd numeric not null,
  primary key (org_id, who, day)
);
create index gateway_unreported_at on gateway_unreported (org_id, at);
create index gateway_unreported_user on gateway_unreported (user_id);

create table person_places (
  org_id text not null references orgs(id) on delete cascade,
  address text not null,
  user_id text references users(id) on delete set null,
  scope text not null,
  primary key (org_id, address)
);
create index person_places_user on person_places (user_id);
