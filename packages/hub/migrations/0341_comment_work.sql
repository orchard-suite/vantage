-- locks: item_rows, page_comments
-- The work a comment became (VAN-5068, ORC-0069): each item Sprout filed from
-- it, in order. While a comment has work, what came of it is read from that
-- work and never written. Work Sprout only offered waits on the comment until
-- its person presses Start or Not now.
alter table page_comments add column offers jsonb;
create table comment_items (
  comment_id text not null references page_comments(id) on delete cascade,
  item_id text not null references item_rows(id) on delete cascade,
  n integer not null,
  created_at timestamptz not null default now(),
  primary key (comment_id, item_id)
);
create index comment_items_item on comment_items (item_id);

-- A conversation that began with comments was named by the link's own text.
with named as (
  update sprout_conversation_rows set title = regexp_replace(title, '^((?:A comment|\d+ comments) on )\[([^\]]+)(?:\].*)?$', '\1\2')
   where title ~ '^(A comment|\d+ comments) on \['
  returning id, title
)
update sprout_events e set body = jsonb_set(e.body, '{title}', to_jsonb(n.title))
  from named n where e.conversation_id = n.id and e.body ->> 'kind' = 'titled' and e.body ->> 'title' ~ '^(A comment|\d+ comments) on \[';
