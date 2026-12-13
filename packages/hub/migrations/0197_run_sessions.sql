-- A session reports itself on every path (VAN-3167). A run keeps the hash
-- of the key its session made, which lets the session's own hooks beat,
-- say its turn, name it, and end it with no token; and a title, the first
-- line of the first prompt its person typed, shown to that person alone.
alter table runs add column key_hash text;
alter table runs add column title text;
create index runs_key on runs (key_hash) where key_hash is not null;

-- A connection-named run that was a piece of a session (VAN-3167): the
-- session's run it belongs to. The events keep the run they were written
-- under; the event keys file each one under its session's run too.
create table run_parts (
  org_id text not null references orgs(id),
  part text not null,
  run text not null,
  at timestamptz not null default now(),
  primary key (org_id, part)
);
create index run_parts_run on run_parts (org_id, run);

analyze runs;
