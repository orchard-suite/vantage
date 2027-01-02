-- What is new in a desk's Playbook (VAN-3223): one line for each change, as
-- whoever made it told the team, and who has read it. A line with a newer
-- one about the same thing is no longer news.
-- locks: orgs, workspaces, users
create table playbook_news (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  about text not null,
  line text not null,
  was text,
  why text,
  by text not null,
  at timestamptz not null default now()
);
comment on column playbook_news.about is 'a question by its id, or a list of steps as play:<id>';
create index playbook_news_newest on playbook_news (workspace_id, at desc);

create table playbook_news_read (
  news_id text not null references playbook_news(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (news_id, user_id)
);
