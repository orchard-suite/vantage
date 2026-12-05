-- A budget on an outcome (VAN-0007): money over the outcome's life, in a
-- currency. What was spent is read from logged hours and run costs, never
-- stored here.
create table outcome_budgets (
  org_id text not null references orgs(id),
  item_id text not null references item_rows(id) on delete cascade,
  amount numeric not null check (amount >= 0),
  currency text not null,
  set_by text not null,
  set_at timestamptz not null default now(),
  primary key (org_id, item_id)
);
