-- Drift is a notice a person hears only after turning it on. A pick saved
-- before this held drift because every kind started on, so no one has
-- chosen it yet: it comes out of every saved pick. Null still means the
-- kinds that start on.
update users set notify_kinds = notify_kinds - 'drift' where notify_kinds ? 'drift';
