-- How busy a person's agents were, minute by minute (VANW-1378): the events
-- each run or conversation made in each minute, counted, with no payload.
-- A session's hooks send theirs in batches; the hub counts its own Sprout
-- conversations as they happen. Today's Agents lane draws the day from it.
create table agent_pulse (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  minute timestamptz not null,
  -- run:<id> for a session's run, conversation:<id> for a Sprout conversation.
  source text not null check (source ~ '^(run|conversation):.'),
  events integer not null check (events > 0),
  primary key (user_id, minute, source)
);
create index agent_pulse_age on agent_pulse (org_id, minute);
