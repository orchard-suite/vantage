-- A week a person submits to the organization's time endpoint (VAN-3096):
-- what was sent, in the schema version it was sent in, and the hash of the
-- token its callback answers with. Each state the endpoint gives is
-- appended, never edited, so the timesheet shows every one.
create table time_submissions (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null,
  week date not null,
  version integer not null,
  body jsonb not null,
  token_hash text not null,
  ref text,
  submitted_by text not null,
  agent_id text,
  submitted_at timestamptz not null default now()
);
create index time_submissions_week on time_submissions (org_id, user_id, week, submitted_at desc);

create table time_submission_events (
  position bigserial primary key,
  submission_id text not null references time_submissions(id) on delete cascade,
  status text not null check (status in ('submitted', 'accepted', 'rejected', 'approved')),
  reason text,
  by text not null check (by in ('person', 'endpoint')),
  at timestamptz not null default now()
);
create index time_submission_events_of on time_submission_events (submission_id, position);
