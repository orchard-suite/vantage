-- What each person's answers did each day, for the admins' one page (VAN-5048): each app they used
-- with its calls and how many failed, each model with its answers, what their daily chief
-- gave, and what the hub itself ran. Dollars are what this hub paid: an answer on the person's own computer
-- is paid for there, and counts here with none. Counts only.
-- locks: orgs, users, sprout_turn_rows, sprout_turns
create table sprout_person_counts (
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  day date not null,
  what text not null check (what in ('app', 'model', 'chief', 'hub')),
  key text not null,
  n integer not null default 0,
  total double precision not null default 0,
  primary key (org_id, day, user_id, what, key)
);
create index sprout_person_counts_person on sprout_person_counts (user_id, day);

-- It is in its person's counts. The fold takes each answer that is not, older ones among them.
alter table sprout_turn_rows add column person_counted boolean not null default false;
create or replace view sprout_turns as select * from sprout_turn_rows where run is null;
create index sprout_turn_rows_person_uncounted on sprout_turn_rows (created_at) where counted and not person_counted and run is null;
analyze sprout_turn_rows;
