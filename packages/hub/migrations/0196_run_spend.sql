-- What a run spent (VAN-3065): each report its runtime sends, in the one
-- shape every runtime sends (ORC-4007): the run's tokens so far by kind
-- for each model, its cost so far at API prices, and the most context one
-- of its turns read since the report before. A report holds totals, never
-- words. Two reports' difference is what the run spent between them, and
-- an item's activity counts it against the items the run worked then.
create table run_spend (
  org_id text not null references orgs(id),
  run text not null,
  at timestamptz not null default now(),
  usage jsonb not null,
  tokens bigint not null,
  usd numeric(14, 6) not null,
  peak int,
  primary key (org_id, run, at)
);
