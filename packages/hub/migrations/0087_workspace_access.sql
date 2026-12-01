-- A workspace's audience comes from the scope tree, it carries one
-- classification level, and it names its work kind. A grant says where it
-- came from: a person set it by hand, or the tree's sync made it (and may
-- take it back). Every grant that exists today was set by hand.
alter table grants add column origin text not null default 'hand' check (origin in ('hand', 'tree'));
alter table grants add column via text;

alter table workspaces add column level text check (level in ('general', 'internal', 'restricted'));
alter table workspaces add column work_kind text;

-- The identity groups a scope's people sign in with, and the scopes a team works for beside its parent.
alter table scopes add column groups text[] not null default '{}';
alter table scopes add column serves text[] not null default '{}';
