-- A turn that reached its person's allowance and that they asked the hub to
-- resume once it resets: which turn, and when. One waits in a conversation
-- at a time, and it goes when the turn goes on or is put away.
create table sprout_resumes (
  conversation_id text primary key references sprout_conversation_rows(id) on delete cascade,
  turn text not null,
  at timestamptz not null
);
create index sprout_resumes_at on sprout_resumes (at);
