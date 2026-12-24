-- A session says whether its instructions reached it. The plugin's start
-- hook asks the hub for its person's stack of instructions with the
-- session's run (POST /session/stack), and the hub marks the run. A
-- session the plugin opened (its connection sent a run key) whose run is
-- still unmarked started without them, and the Money room says so on its
-- person's day (VAN-5074). A run of before was never asked: it holds null,
-- and counts as neither.
alter table runs add column stacked boolean;
alter table runs alter column stacked set default false;
