-- A token's maker hears when an admin gives it an end date (VAN-5048
-- point 4): the notice kind `token`.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof',
  'bundle', 'bundle-ask', 'job', 'request', 'token'
));
