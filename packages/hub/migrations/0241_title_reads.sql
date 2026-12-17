-- The cold reader reads each title as a person new to the program would
-- (VAN-0023). A row is one title, in its exact words, read once with its
-- verdict, so no run reads the same words twice; a new title is read again.
-- A title that fails is a miss against its writer, of its own sort.
create table title_reads (
  id text primary key,
  org_id text not null references orgs(id),
  target_id text not null,
  title text not null,
  at timestamptz not null default now(),
  pass boolean not null,
  why text not null,
  unique (target_id, title)
);

alter table card_misses drop constraint card_misses_miss_check;
alter table card_misses add constraint card_misses_miss_check check (miss in ('explain', 'question-back', 'refused-ask', 'cold-read', 'cold-title'));
