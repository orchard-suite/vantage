-- The hub's copy of what the Health room shows for each window
-- (VAN-3123 point 2): the load view, the workers' facts beside it, and
-- the hour of work the room opens on, worked out by the worker and kept
-- here, so the room and the load answer read one row. hours is the
-- window (24, 168, or 720); copy is json, so it reads back in the order
-- it was written, and null for a window not yet worked out; built_at is
-- when the worker last worked it out, wanted_at when a page or an agent
-- last read it, and taken_until how long one worker holds it to work it
-- out again.
create table load_copies (
  org_id text not null references orgs(id) on delete cascade,
  hours int not null,
  copy json,
  built_at timestamptz not null default 'epoch',
  wanted_at timestamptz,
  taken_until timestamptz,
  primary key (org_id, hours)
);
