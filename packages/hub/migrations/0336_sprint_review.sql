-- A finished sprint's review (VAN-3211): one fact on the plan, worked out
-- from its `review` events like every other column of its row. The one read
-- that finds the open ones for an owner goes through the index below. The
-- view reads every column of the rows, so it is made again.
--
-- A comment on the review page is a page comment (VAN-5068) whose anchor
-- names a picture or an epic. Its batch goes to no conversation: each
-- comment becomes an item, which the comment then names.
--
-- A review's checks are the hub's own pass over its pictures: one row for
-- each finished screen, queued as the review opens, each looked at once.
--
-- The commits that changed a screen are found by the work they name.
-- locks: orgs, items, item_rows, comment_batches, page_comments, ai_asks, run_commits
alter table item_rows add column review jsonb;
drop view items;
create view items as select * from item_rows where discarded is null;
create index item_rows_review on item_rows (org_id, owner_id) where review is not null and not (review ? 'ended') and discarded is null;
alter table comment_batches alter column conversation_id drop not null;
alter table page_comments add column item_id text;
create table review_checks (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  plan_id text not null references item_rows(id) on delete cascade,
  item_id text not null references item_rows(id) on delete cascade,
  file_id text not null,
  screen text not null,
  n integer not null,
  attempts integer not null default 0,
  taken_at timestamptz,
  ended_at timestamptz,
  outcome text check (outcome in ('matches', 'differs', 'nothing to compare', 'failed')),
  findings jsonb not null default '[]',
  cost_usd double precision not null default 0,
  created_at timestamptz not null default now(),
  unique (plan_id, file_id)
);
create index review_checks_open on review_checks (created_at, n) where ended_at is null;
alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk', 'explain', 'standing', 'review'));
create index run_commits_screens on run_commits using gin (work) where screens <> '{}';
analyze item_rows;
