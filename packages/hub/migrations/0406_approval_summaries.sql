-- locks: orgs, users, ai_asks
-- Explain with Sprout on an approval that waits in another system. Each row
-- is one explanation: the facts it was asked to say, until it is written,
-- and then its words. Its print is made from those facts, so a reader who
-- sees the same facts gets the same words with no model call, and one who
-- sees less gets their own. `subject` is the approval's key in the estate's
-- approvals inbox. `held` is what the words are held to: the things the
-- facts name, what the words must tell, and the items they were read from.
create table approval_summaries (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  subject text not null,
  user_id text not null references users(id) on delete cascade,
  print text not null,
  facts text,
  held jsonb not null,
  asked_at timestamptz not null default now(),
  taken_at timestamptz,
  ended_at timestamptz,
  outcome text check (outcome in ('written', 'failed')),
  said jsonb,
  note text
);
-- Two people who open one approval at once wait on one write.
create unique index approval_summaries_open on approval_summaries (org_id, subject, print) where ended_at is null;
create index approval_summaries_waiting on approval_summaries (asked_at) where ended_at is null;
create index approval_summaries_kept on approval_summaries (org_id, subject, ended_at desc);

alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk', 'explain', 'standing', 'review', 'voice', 'item', 'approval'));
