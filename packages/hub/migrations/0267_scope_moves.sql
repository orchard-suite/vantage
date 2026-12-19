-- A scope whose id moved in the catalog (ORC-1029): the id it had, the id
-- it has now, and when the hub moved what it kept under the old one. Each
-- move is made once; the row is how a tree read again knows it is done,
-- and how a reader of an old id finds the scope it became.
create table scope_moves (
  org_id text not null references orgs(id),
  was text not null,
  became text not null,
  at timestamptz not null default now(),
  primary key (org_id, was)
);
