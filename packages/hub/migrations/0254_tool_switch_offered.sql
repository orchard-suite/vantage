-- What the catalog offers of each switched personal template, as the hub's
-- net last read it (ORC-0067). A switch on at an older version than the
-- one offered serves nobody until an admin turns the newer one on, so the
-- hub tells its admins once for each such version, with the notice kind
-- `tools`, and Today says the person's tools wait on that.
alter table tool_switches add column offered integer;
alter table tool_switches add column offered_at timestamptz;
update tool_switches set offered = version, offered_at = set_at where is_on;

alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof',
  'bundle', 'bundle-ask', 'job', 'request', 'token', 'tools'
));
