-- Leases on any thing, and the versions a run read (VAN-3066). A lease
-- tells everyone who works on a record, a page, a document, or a view, and
-- since when; it never blocks a write, and it lapses unless a call on the
-- thing renews it. An item's lease is its claim, kept on the item. A read
-- is kept per run so a write made from it merges against what was read.
create table leases (
  org_id text not null references orgs(id) on delete cascade,
  thing text not null,
  address text not null,
  run text not null,
  user_id text references users(id) on delete cascade,
  agent text,
  since timestamptz not null default now(),
  until timestamptz not null,
  primary key (org_id, thing)
);
create index leases_until on leases (until);

create table run_reads (
  org_id text not null references orgs(id) on delete cascade,
  run text not null,
  thing text not null,
  version text not null,
  at timestamptz not null default now(),
  primary key (org_id, run, thing)
);
create index run_reads_at on run_reads (at);
