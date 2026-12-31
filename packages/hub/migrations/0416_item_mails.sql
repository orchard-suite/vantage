-- The mails a request was filed from and answered by (VAN-3155 point 15),
-- so a mail that answers one of them joins that request. A mail is known by
-- its Message-ID, kept as its hash: only whether two are the same is read.
-- locks: orgs, item_rows
create table item_mails (
  org_id text not null references orgs(id) on delete cascade,
  mail text not null,
  item_id text not null references item_rows(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (org_id, mail)
);
create index item_mails_item on item_mails (item_id);
