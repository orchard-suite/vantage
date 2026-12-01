-- A person's own favorite workspaces, in their order, and the workspaces the
-- organization pins that they hid (VAN-5012). The pins themselves are the
-- organization's setting, orgs.settings.favorites.
create table workspace_favorites (
  user_id text not null references users(id) on delete cascade,
  workspace_id text not null references workspaces(id) on delete cascade,
  kind text not null check (kind in ('favorite', 'hidden')),
  position integer not null default 0,
  primary key (user_id, workspace_id, kind)
);
