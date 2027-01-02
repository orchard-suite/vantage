-- locks: sprout_conversation_rows, users, orgs
-- An Orrery action's form open in a chat (VAN-5109): what it holds as its
-- person types, so it opens again as they left it, and what came of it. What
-- a run gives back is never here.
create table sprout_forms (
  id text primary key,
  conversation_id text not null references sprout_conversation_rows(id) on delete cascade,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  -- The action's id in Orrery, and its title as the card shows it.
  action text not null,
  title text not null,
  about text,
  -- What is filled in: {entity, inputs}.
  fill jsonb not null,
  -- What the form still needs and what is wrong, as its page said last.
  missing jsonb not null default '[]',
  wrong jsonb not null default '[]',
  state text not null default 'open' check (state in ('open', 'done')),
  -- What came of it: a run, a run on the calendar, or discarded.
  stand jsonb,
  -- Whether Sprout knows all of it, with a message of the person's.
  told boolean not null default true,
  created_at timestamptz not null default now(),
  moved_at timestamptz not null default now()
);
-- One open form for each action in a conversation.
create unique index sprout_forms_open on sprout_forms (conversation_id, action) where state = 'open';
create index sprout_forms_untold on sprout_forms (conversation_id) where not told;
