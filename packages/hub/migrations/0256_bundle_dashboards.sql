-- A bundle holds a dashboard (VAN-5079): a space's dashboard shared with
-- people outside the space, by its space and its slug, so a space's
-- Overview is shared before its owner ever saves it. Its reader opens
-- that dashboard alone; nothing else of the space opens to them.
alter table bundle_members drop constraint bundle_members_kind_check;
alter table bundle_members add constraint bundle_members_kind_check check (kind in ('workspace', 'folder', 'document', 'page', 'bundle', 'query', 'dashboard'));
