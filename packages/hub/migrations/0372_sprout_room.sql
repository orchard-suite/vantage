-- What runs on Sprout's servers (VANW-7614): the shared host's last word on
-- its nodes and boxes, the day it had, and how each person's own computer is
-- doing. Names, sizes, and counts only: never a word of a conversation.
-- locks: orgs, users

-- The last room the shared host told, the highest memory each box in it has
-- used ({"<box>": bytes}), and the agents killed at their memory ceiling in
-- the last day.
create table sprout_rooms (
  org_id text primary key references orgs(id) on delete cascade,
  said jsonb not null,
  tops jsonb not null default '{}',
  kills jsonb not null default '[]',
  heard_at timestamptz not null default now()
);

-- Five minutes of a room, at its fullest: cores on the nodes for boxes, and
-- the cores builders, chats and jobs, and warm boxes keep of them.
create table sprout_room_slots (
  org_id text not null references orgs(id) on delete cascade,
  at timestamptz not null,
  nodes integer not null,
  room double precision not null,
  builders integer not null,
  chats integer not null,
  builder_cpu double precision not null,
  chat_cpu double precision not null,
  warm_cpu double precision not null,
  -- Warm boxes a builder could take.
  warm_builders integer not null default 0,
  -- The most people whose box waited for a node at once.
  waited integer not null default 0,
  -- The cores builders used, added up over each look at each builder.
  used double precision not null default 0,
  looks integer not null default 0,
  primary key (org_id, at)
);

-- What Tender last told of a person's own computer.
create table sprout_computers (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  machine text not null,
  said jsonb not null,
  told_at timestamptz not null,
  heard_at timestamptz not null default now(),
  primary key (org_id, user_id, machine)
);
