-- One stack of instructions, worked out in one place (VANW-7788).
--
-- What the estate's Toolshed last said a person or a builder is handed, so
-- an hour it does not answer drops no layer from anyone's instructions.
create table handed_out (
  org_id text not null references orgs(id) on delete cascade,
  who text not null,
  answer jsonb not null,
  at timestamptz not null default now(),
  primary key (org_id, who)
);

-- The spaces whose layer a conversation holds, so each is said once, where
-- its work first goes there. `stays` is one in the instructions its
-- session opened with, which no compaction takes from it.
create table run_layers (
  org_id text not null references orgs(id) on delete cascade,
  run text not null,
  workspace_id text not null references workspaces(id) on delete cascade,
  stays boolean not null default false,
  at timestamptz not null default now(),
  primary key (org_id, run, workspace_id)
);

-- A builder is the one the estate's shed declares by this name. The view
-- reads every column of the rows, so it is made again.
-- locks: orgs, workspaces, sprout_conversation_rows, sprout_conversations
alter table sprout_conversation_rows add column builder text;
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;

-- A space no longer names the domains its work reads: a person's layers
-- are the same in every space.
update workspaces set settings = settings - 'domains' where settings ? 'domains';
