-- Insights ship as a kind (VAN-3032); its owner hears of a new one.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight'
));
