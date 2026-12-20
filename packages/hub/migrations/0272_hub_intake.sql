-- A vantage-hub connector's intake (VAN-3213): the requests on another hub
-- meant for the connector's space that no item there answers yet, each
-- with its text as that hub writes it. Each read replaces what its source
-- held, so a request answered or gone there leaves. A job on intake reads
-- them to write the work each becomes.
create table hub_intake (
  source_id text not null references sources(id) on delete cascade,
  org_id text not null,
  key text not null,
  title text not null,
  url text not null,
  state text not null,
  asker text,
  text text not null,
  first_seen timestamptz not null default now(),
  read_at timestamptz not null,
  primary key (source_id, key)
);
create index hub_intake_org on hub_intake (org_id);
