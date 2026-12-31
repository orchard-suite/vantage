-- What an agent on a person's computer asks them now, in the app it runs
-- in: a question, a plan to approve, or a secret to type (VANW-7789). Its
-- hook sends each as the tool opens it, so the same question is open in two
-- places, and an answer in either closes both. A row lives only while the
-- question is open: it is deleted as it closes, so the hub keeps no history
-- of what was asked there. A secret is its label alone; its value never
-- reaches the hub (VAN-2044).
--
--   body         the question as its tool drew it
--   link         the conversation in its own app
--   item_id      the work the run held as it asked
--   answer       what the person answered here, until the app takes it
--   picked_at    when the machine's listener was last handed the answer
--   landed_at    when the app took it
--   missed       why the last answer did not reach it
create table run_asks (
  org_id text not null,
  run text not null,
  call text not null,
  user_id text not null references users(id) on delete cascade,
  kind text not null check (kind in ('question', 'plan', 'secret')),
  body jsonb not null,
  link text,
  item_id text,
  asked_at timestamptz not null default now(),
  answer text,
  answered_at timestamptz,
  picked_at timestamptz,
  landed_at timestamptz,
  missed text,
  primary key (org_id, run, call)
);
create index run_asks_person on run_asks (org_id, user_id);
create index run_asks_item on run_asks (item_id) where item_id is not null;
