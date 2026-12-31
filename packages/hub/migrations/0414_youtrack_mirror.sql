-- A space may mirror a YouTrack project too (VAN-3052). Its tickets become
-- items, so it names a type, as a Jira mirror does.
-- locks: workspace_mirrors
alter table workspace_mirrors drop constraint workspace_mirrors_tracker_check;
alter table workspace_mirrors add constraint workspace_mirrors_tracker_check check (tracker in ('jira', 'youtrack', 'confluence'));
alter table workspace_mirrors drop constraint workspace_mirrors_kind_check;
alter table workspace_mirrors add constraint workspace_mirrors_kind_check check (tracker = 'confluence' or kind_id is not null);
