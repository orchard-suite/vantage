-- A person opened a job run's delivery on their Desk (VAN-5040): it is no
-- longer new to them. Beside desk_looks, which says when they last
-- marked every run seen.
create table delivery_looks (
  user_id text not null references users(id) on delete cascade,
  run text not null,
  at timestamptz not null,
  primary key (user_id, run)
);
