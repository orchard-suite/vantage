-- What stands between a stranger and a thing they could guess. Each wrong
-- try at a secret short enough to guess is counted here, where every pod
-- counts together. A session signed out of before its time is kept until it
-- would have ended by itself. A connected app's last spent refresh token is
-- kept, so one used twice is seen.
-- locks: notifications, oauth_grants
create table guess_counts (
  door text not null,
  subject text not null,
  -- Wrong tries since the last right one, which set the wait.
  run int not null default 0,
  -- Wrong tries in all, which a right one never takes away.
  total int not null default 0,
  wait_until timestamptz,
  last_at timestamptz not null default now(),
  primary key (door, subject)
);
create table ended_sessions (
  mark text primary key,
  ended_at timestamptz not null default now()
);
alter table oauth_grants add column spent_hash text;
-- An admin hears when someone may be trying to get in.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof', 'ended',
  'bundle', 'bundle-ask', 'job', 'rule', 'request', 'token', 'tools', 'voice', 'security'
));
