-- A person's comments on parts of a page (VAN-5068): their own layer on the
-- thing, private to them. A comment with no batch is a draft, saved as it is
-- written; Send puts a page's drafts into one batch, numbered, and hands them
-- to Sprout in one message. Sprout writes each comment's result back into
-- the batch. A sent batch names its conversation; it is never shared.
create table comment_batches (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  page text not null,
  title text not null,
  note text,
  conversation_id text not null,
  sent_at timestamptz not null default now()
);
create index comment_batches_page on comment_batches (user_id, page, sent_at desc);

create table page_comments (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  page text not null,
  title text not null,
  address text,
  anchor jsonb not null,
  body text not null,
  pictures jsonb not null default '[]',
  batch_id text references comment_batches(id) on delete cascade,
  n integer,
  result text check (result in ('open', 'changed', 'answered', 'needs-you')),
  answer text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index page_comments_drafts on page_comments (user_id, page) where batch_id is null;
create index page_comments_batch on page_comments (batch_id, n);
