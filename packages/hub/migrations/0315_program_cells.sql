-- locks: item_parts, scopes, workspaces
-- What the program read keeps for each scope and space (VAN-3123, its
-- Design on facts that span many items): each part's count and first rows,
-- worked out by src/program/cells.ts for one space at a time, so a reader
-- takes the rows of only the spaces they may open. A change leaves a mark
-- on the space it touched, and the worker works that space out again.
--
-- Each kept part row names its item's space, so a change marks the space
-- the item left as well as the one it is in, and a space's candidates are
-- read by index. The facts' version moves with this column, so the read
-- model works every row out again.
alter table item_parts add column workspace_id text;
create index item_parts_space on item_parts (org_id, part, workspace_id);

-- One row for each scope read and space that holds any of its program read.
create table program_cells (
  org_id text not null,
  label text not null,
  workspace_id text not null,
  data jsonb not null,
  primary key (org_id, label, workspace_id)
);
create index program_cells_space on program_cells (workspace_id);

-- The day each space was worked out for: a part that reads the day is good for that day only.
create table program_cell_spaces (
  workspace_id text primary key,
  org_id text not null,
  day date not null
);

-- The spaces a change touched, which the worker works out again. A mark
-- is only ever added, never upserted, so a write never waits on the worker
-- that reads them, and the worker takes away only the marks it read.
create table program_cell_marks (
  id bigserial primary key,
  workspace_id text not null,
  org_id text not null
);

-- Which scopes a space's items count under reads the organization's scope
-- tree and every space's place, so a change to either works out every
-- space of the organization again; a space's slug is in each of its rows.
create function program_cells_mark_org() returns trigger language plpgsql as $$
declare
  org text := case when tg_op = 'DELETE' then old.org_id else new.org_id end;
begin
  insert into program_cell_marks (workspace_id, org_id) select w.id, w.org_id from workspaces w where w.org_id = org;
  return null;
end $$;

create trigger program_cells_scopes after insert or delete on scopes for each row execute function program_cells_mark_org();
create trigger program_cells_scopes_moved after update of id, parent on scopes for each row
  when ((old.id, old.parent) is distinct from (new.id, new.parent)) execute function program_cells_mark_org();
create trigger program_cells_spaces after insert or delete on workspaces for each row execute function program_cells_mark_org();
create trigger program_cells_spaces_moved after update of scope, program, sister_id, disabled_at, slug on workspaces for each row
  when ((old.scope, old.program, old.sister_id, old.disabled_at, old.slug) is distinct from (new.scope, new.program, new.sister_id, new.disabled_at, new.slug))
  execute function program_cells_mark_org();
