-- A person's role in the Control room is one of three on a ladder
-- (VAN-2034): reader (System reader), admin (System admin), platform
-- (Platform admin, the role once called org admin). It replaces the org
-- admin switch; every org admin becomes a Platform admin. The org reader
-- switch stays, for content alone (VAN-3081).
alter table users add column system_role text check (system_role in ('reader', 'admin', 'platform'));
update users set system_role = 'platform' where is_admin;

-- Content reach is a Platform admin's or an org reader's.
create or replace function workspace_granted(ws text, who text, teams text[]) returns boolean language sql stable as $$
  select exists (select 1 from workspaces w where w.id = ws and w.owner_user_id = who)
      or exists (select 1 from grants g join workspaces w on w.id = g.workspace_id where g.workspace_id = ws and (
           (g.subject_kind = 'org' and g.subject_id = w.org_id) or (g.subject_kind = 'user' and g.subject_id = who) or (g.subject_kind = 'team' and g.subject_id = any(teams))))
      or exists (select 1 from users u where u.id = who and (u.system_role = 'platform' or u.is_reader))
$$;

alter table users drop column is_admin;
