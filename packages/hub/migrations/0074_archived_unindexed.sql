-- An archived or deleted workspace's items are out of the search index
-- (VAN-3077): archiving clears their search words and restoring writes
-- them again. Workspaces archived before that clear theirs here.
update items set search = null where workspace_id in (select id from workspaces where disabled_at is not null);
