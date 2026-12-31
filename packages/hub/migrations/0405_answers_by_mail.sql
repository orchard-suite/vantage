-- A person answers a notice of a request by replying to it, and a space
-- takes requests by mail at an address of its own (VAN-3155).
--
--   reply_tokens     what an answer to one notice is taken on: the token's
--                    hash, never the token. The notice names its person;
--                    question_id is what it asked, and follows says it was
--                    told because its person watches the request, so it
--                    answers nothing once they stop.
--   workspaces_mail  one space holds an address, across the hub, since
--                    Dispatch hands the hub all of its mail in one stream.
-- locks: workspaces, item_rows, notifications
create unique index workspaces_mail on workspaces ((settings ->> 'mail')) where settings ->> 'mail' is not null;
create table reply_tokens (
  token_hash text primary key,
  item_id text not null references item_rows(id) on delete cascade,
  notification_id text not null references notifications(id) on delete cascade,
  question_id text,
  follows boolean not null default false,
  created_at timestamptz not null default now()
);
create index reply_tokens_item on reply_tokens (item_id);
create index reply_tokens_notification on reply_tokens (notification_id);
