-- The listener on a person's machine comes with the plugin and turns on by
-- itself (ORC-1027). It speaks for its person with a key the plugin made on
-- the machine and sent over its signed-in connection; the hub keeps the
-- key's hash tied to that person, and the key opens the listener's beat
-- alone. Only an admin turns a listener off (ORC-0076): for the hub in its
-- settings, or for one person here.
create table listener_keys (
  key_hash text primary key,
  org_id text not null,
  user_id text not null references users(id) on delete cascade,
  made_at timestamptz not null default now()
);

alter table users add column listener_off boolean not null default false;
