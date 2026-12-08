-- A session that waits resumes when its wait ends (ORC-1021). item_rows
-- keeps the agent run whose act made the item's newest wait (waiter),
-- folded from the event that made it, and marks a resume hold a wake made
-- (resume_woke): only the session that waited may claim the item then.
-- A run keeps the seat its bridge said it sits in: the machine, the app,
-- and the app's own session or thread. A person's machine may run a
-- listener that resumes its own sessions; it beats like a bridge.
alter table item_rows add column waiter jsonb;
alter table item_rows add column resume_woke boolean not null default false;
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_waiter on item_rows (org_id) where waiter is not null;
create index item_rows_woke on item_rows (resume_run) where resume_woke;

alter table runs add column seat jsonb;

create table listeners (
  org_id text not null,
  user_id text not null references users(id) on delete cascade,
  machine text not null,
  apps jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  awake_since timestamptz not null default now(),
  primary key (org_id, user_id, machine)
);

analyze item_rows;
