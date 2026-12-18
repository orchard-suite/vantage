-- A restricted-area mark binds one conversation, never a host, a device, or
-- an agent (VAN-2042). A call that named no run was marked under its agent
-- (agent:<id>) or its person (user:<id>), a run every conversation on the
-- machine shared, so one touch fenced them all. Such a run holds no mark
-- now; the hub's own per-conversation runs (agent:<id>:<conversation>) keep
-- theirs.
delete from run_marks where run ~ '^agent:[^:]+$' or run like 'user:%';
