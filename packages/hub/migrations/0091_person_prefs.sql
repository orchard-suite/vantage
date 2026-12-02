-- A person's own settings that must follow them to every device: whether
-- the Spaces panel is open, and what later parts add (a view's display, a
-- start page, density). One row per person and setting name; the hub keeps
-- the list of names and each value's shape (src/prefs/model.ts).
create table person_prefs (
  user_id text not null references users(id) on delete cascade,
  name text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, name)
);
