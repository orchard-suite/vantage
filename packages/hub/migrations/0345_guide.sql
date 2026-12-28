-- A program's guide (VAN-5098): when each of its pages was last right, who
-- said so, and where each reader is in the book. The guide's words stay
-- where they live, in a document or in the release that carries them; a
-- guide is named by its own key, `help` or a document's id.
-- locks: orgs, users
create table guide_pages (
  org_id text not null references orgs(id) on delete cascade,
  guide text not null,
  page text not null,
  -- The words of the page as the hub first saw them; new words are a new start.
  hash text not null,
  -- When the page was last right: its words changed, or a person said it still is.
  since timestamptz not null default now(),
  -- What its features opened on then, and how its pictures looked; none until first read.
  doors text,
  pictures jsonb not null default '{}'::jsonb,
  -- When either was first seen to differ.
  doors_moved timestamptz,
  pictures_moved timestamptz,
  -- Put away by a person: its feature is gone.
  away timestamptz,
  primary key (org_id, guide, page)
);
-- Each thing a person or an agent said of a page: it is still right, put it away, keep it, or here is a draft.
create table guide_marks (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  guide text not null,
  -- A page, or `feature:<key>` for one that has none yet.
  page text not null,
  act text not null check (act in ('right', 'away', 'keep', 'draft')),
  -- The item a draft is written on.
  item text,
  by_user text references users(id) on delete set null,
  by_agent text,
  at timestamptz not null default now()
);
create index guide_marks_page on guide_marks (org_id, guide, page, at desc);
-- Where a reader is: the path they picked, and the chapters they read to the end.
create table guide_readers (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  guide text not null,
  path text,
  chapters text[] not null default '{}',
  -- When they starred it. A guide kept in a document is starred as any document is.
  starred_at timestamptz,
  at timestamptz not null default now(),
  primary key (org_id, user_id, guide)
);
-- The frame shows whether a reader starred the guide, so a star moves their number; the chapters they read change nothing it shows.
create trigger reader_guides after insert or delete on guide_readers for each row execute function reader_bump_row();
create trigger reader_guides_changed after update on guide_readers for each row
  when ((old.starred_at is null) is distinct from (new.starred_at is null))
  execute function reader_bump_row();
