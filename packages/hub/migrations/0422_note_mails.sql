-- A note for the team may go by mail to someone outside a request, such as
-- a vendor or another team (VAN-3155 point 10).
--
--   note_mails     each mail of a note: one address, and whether it went.
--                  The note's event names the mail, so an answer finds the
--                  note it answers.
--   reply_tokens   an answer is to a notice or to one of these mails, and
--                  never to both.
-- locks: orgs, item_rows, notifications, reply_tokens
create table note_mails (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  item_id text not null references item_rows(id) on delete cascade,
  address text not null,
  state text not null default 'waiting' check (state in ('waiting', 'sent', 'failed')),
  detail text,
  created_at timestamptz not null default now()
);
create index note_mails_item on note_mails (item_id);
alter table reply_tokens alter column notification_id drop not null;
alter table reply_tokens add column mail_id text references note_mails(id) on delete cascade;
alter table reply_tokens add constraint reply_tokens_one check (num_nonnulls(notification_id, mail_id) = 1);
create index reply_tokens_mail on reply_tokens (mail_id) where mail_id is not null;
