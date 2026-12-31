-- locks: comments, notifications, reply_tokens
-- When a comment's writer last changed its words (VAN-5017).
alter table comments add column edited_at timestamptz;
-- People who follow a record, a page, or a thread hear when someone writes a note there.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention', 'note',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof', 'ended',
  'bundle', 'bundle-ask', 'job', 'rule', 'request', 'token', 'tools', 'voice', 'security', 'target'
));
-- An answer sent back to a notice of a note joins that note's thread, and stays with the team where the note was the team's.
alter table reply_tokens add column note_id bigint, add column note_team boolean not null default false;
