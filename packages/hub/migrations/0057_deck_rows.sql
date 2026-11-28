-- The last rows a deck's data set read from a source (VAN-3035). A render
-- reads a saved query or a report's data set through an Orrery source and
-- keeps what it got here, so a source that does not answer next time
-- leaves the deck its last rows, marked stale, instead of nothing.
create table deck_rows (
  source_id text not null references sources(id) on delete cascade,
  -- What was read of the source: query:<id>, or report:<key>/<set>.
  what text not null,
  rows jsonb not null,
  read_at timestamptz not null default now(),
  primary key (source_id, what)
);
