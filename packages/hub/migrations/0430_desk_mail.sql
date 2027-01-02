-- Customer mail on a desk (VAN-3224). The catalog holds the mail, and the
-- hub keeps none of it here: only which of it a person said needs no
-- answer, by the hash of its Message-ID, and whose customer mail becomes a
-- ticket by itself, on which desk, and since when. Someone outside the
-- organization, known only by the address they wrote from, is marked, so
-- what the hub sends them never points where they cannot go.
-- locks: orgs, workspaces, users
alter table users add column outside boolean not null default false;
comment on column users.outside is 'a customer the hub knows by the address they wrote from alone; signing in ends it';
analyze users;

create table desk_mail_done (
  user_id text not null references users(id) on delete cascade,
  mail text not null,
  at timestamptz not null default now(),
  primary key (user_id, mail)
);

create table desk_mail_own (
  user_id text primary key references users(id) on delete cascade,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  since timestamptz not null default now()
);
comment on table desk_mail_own is 'people whose customer mail becomes a ticket by itself';
create index desk_mail_own_space on desk_mail_own (workspace_id);
