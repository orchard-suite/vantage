-- The hub's copy of each person's day from their own tools (VAN-3192):
-- what the Timeline shows of each live source, read as the person by the
-- worker and kept here, so Today answers from it at once and a rollout
-- keeps it. reads holds each live source's activity and gap; read_at is
-- when the worker last read it, wanted_at when the person last asked for
-- it, and taken_until how long one worker holds it to read it again. A
-- day older than two weeks is deleted, and a person removed from the hub
-- takes their copy with them.
create table day_copies (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  day date not null,
  reads jsonb not null default '[]',
  read_at timestamptz not null default 'epoch',
  wanted_at timestamptz,
  taken_until timestamptz,
  primary key (user_id, day)
);
create index day_copies_org on day_copies (org_id);

-- The faces the person's day names, as their own reads found them: an
-- image as a data URL, or null when the colleague has none.
create table day_photos (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  photo_id text not null,
  image text,
  read_at timestamptz not null default now(),
  primary key (user_id, photo_id)
);
create index day_photos_org on day_photos (org_id);
