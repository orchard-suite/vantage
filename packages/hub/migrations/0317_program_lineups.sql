-- locks: program_cell_marks
-- The lineup of each kind whose items line up as epics (src/program/lineups.ts),
-- kept beside the program read's cells: each initiative's free and skipped
-- items, its place among every kind's initiatives, and each item it names
-- with its space and scope, so a reader names only what they may see. A
-- change to an item marks the kind of each top above it, before and after.
alter table program_cell_marks alter column workspace_id drop not null;
alter table program_cell_marks add column kind_id text;

create table program_lineups (
  kind_id text primary key,
  org_id text not null,
  data jsonb not null
);
