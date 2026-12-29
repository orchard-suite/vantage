-- The notes under a journal day (JNL-5004): each fact the journal job took
-- from a turn, with the subject it belongs to and who did it. The day's page
-- is the story, written from them; the notes are kept beside it for agents and
-- for a day that is written again. A turn sent again replaces its own notes.
-- A turn also says whether its agent still had work running when it was sent.
-- locks: journal_turns, orgs, workspaces
create table journal_notes (
  id text primary key,
  seq bigint generated always as identity,
  org_id text not null references orgs(id),
  workspace_id text not null references workspaces(id) on delete cascade,
  day text not null,
  subject text not null,
  who text not null check (who in ('me', 'agent', 'other')),
  text text not null,
  turn text,
  at timestamptz,
  created_at timestamptz not null default now()
);
create index journal_notes_day on journal_notes (workspace_id, day, seq);
alter table journal_turns add column open boolean not null default false;
analyze journal_turns;
