-- What Sprout wrote in a conversation, noted by the hub as it writes it,
-- whatever carried the write: a tool of the hub's, a plain call to its
-- API, or an answer too long to come back whole. The step that ends next
-- takes its rows into its own end, and the chat draws a card for each.
create table sprout_made (
  id bigserial primary key,
  conversation_id text not null references sprout_conversation_rows(id) on delete cascade,
  at timestamptz not null default now(),
  thing jsonb not null
);
create index sprout_made_conversation on sprout_made (conversation_id, at);
