-- locks: comments, notifications
-- What came of a comment's thread, in one line, for whoever settled it to leave (VAN-5017); null when they left none.
alter table comments add column outcome text;
-- When its writer last changed its words.
alter table comments add column edited_at timestamptz;
-- People who follow a record, a page, or a thread hear when someone writes a note there.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention', 'note',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof', 'ended',
  'bundle', 'bundle-ask', 'job', 'rule', 'request', 'token', 'tools', 'voice', 'security', 'target'
));
