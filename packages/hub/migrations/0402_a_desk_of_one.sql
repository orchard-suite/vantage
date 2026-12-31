-- A person's own space is a desk of one (VAN-3155 point 19): only the
-- person's manager and a Platform admin file there, so it names no filer
-- and no stakeholder, and it keeps no lanes and no help pages of its own. What a personal
-- space named before goes, a waiting invite to such a role with it.
delete from filers f using workspaces w where w.id = f.workspace_id and w.kind = 'personal';
delete from invites i using workspaces w where w.id = i.workspace_id and w.kind = 'personal' and i.role in ('filer', 'stakeholder') and i.accepted_at is null;
update workspaces set settings = settings - 'lanes' - 'help' where kind = 'personal' and settings ?| array['lanes', 'help'];
