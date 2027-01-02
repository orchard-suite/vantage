-- Vantage's own service desk (VAN-3225): the grant and the standing its
-- admins hold there because they are admins, told apart from one a person
-- gave by hand; and each problem a person reported, so a second report of
-- the same tool opens the request the first one made.
-- locks: orgs, users, grants, desk_people, item_rows
alter table grants drop constraint grants_origin_check;
alter table grants add constraint grants_origin_check check (origin in ('hand', 'tree', 'role'));
alter table desk_people add column origin text not null default 'hand' check (origin in ('hand', 'role'));
comment on column desk_people.origin is 'role: held because they are a Platform admin, and gone when they are not';

create table problem_reports (
  user_id text not null references users(id) on delete cascade,
  tool text not null,
  org_id text not null references orgs(id),
  item_id text not null references item_rows(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (user_id, tool)
);
create index problem_reports_tool on problem_reports (org_id, tool);
comment on table problem_reports is 'the newest request each person made about each tool';
