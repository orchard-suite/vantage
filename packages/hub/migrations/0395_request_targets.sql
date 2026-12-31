-- Whoever works a request hears when a target of its lane runs low, and when it has passed (VAN-3155 point 16).
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof', 'ended',
  'bundle', 'bundle-ask', 'job', 'rule', 'request', 'token', 'tools', 'voice', 'security', 'target'
));
