-- A suggested ruling on a record that waits (VAN-3158): accept or decline,
-- with the note that carries its analysis. One per record, the newest; it
-- stands only while the record still waits as it did when it was made.
create table decision_suggestions (
  decision_id text primary key references decisions(id) on delete cascade,
  org_id text not null references orgs(id),
  -- What the record waited on when it was made: its head revision and any pending revision or promotion.
  basis text not null,
  ruling text not null check (ruling in ('accept', 'decline')),
  note text not null,
  user_id text references users(id) on delete set null,
  agent text,
  at timestamptz not null default now()
);
