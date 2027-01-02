-- A desk's Playbook (VAN-3223): what its manager decided about how the desk
-- works, one row each time. The newest row of a question holds; the ones
-- before it stay as the history of what was decided and by whom. A question
-- with no row works on its usual answer.
-- locks: orgs, workspaces
create table playbook_answers (
  id text primary key,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  question text not null,
  answer jsonb not null,
  by text,
  at timestamptz not null default now()
);
create index playbook_answers_newest on playbook_answers (workspace_id, question, at desc);

create trigger shared_playbook_answers after insert or update or delete on playbook_answers for each row execute function shared_bump('rules');
